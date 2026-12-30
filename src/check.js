// The independent spec check. The question it answers: does this tech pack, as written, describe the product in the photo?
//
//   1. A brief is built from the pack ALONE: materials, colours, measurements, construction, artwork. No photo and no free-text
//      description or notes (the assistant wrote those while looking at the photo), so nothing the drafter saw leaks in.
//   2. An image model draws a photorealistic product from that brief. It never sees the photo either.
//   3. A separate model call compares the render with the client's photo and prompt, attribute by attribute, and points at the
//      pack field that explains each difference.
//
// Without an image model the check still runs: the written brief is compared with the photo and the result says there was no render.
import './tp-units.js';
import Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';
import { normalizeTechPack } from './techpack.js';
import { dataUrlToImageBlock } from './ai.js';
import { timed, trackedFetch } from './telemetry.js';
import { googleImageConfig, geminiImage } from './google-ai.js';
import { groundFor, onGround, cutGround } from './clear-ground.js';
import { fileURLToPath } from 'node:url';

const { parseIn } = globalThis.FBTP_UNITS;
export const CHECK_MODEL = () => process.env.CHECK_MODEL || process.env.AI_MODEL || 'claude-opus-5-5';
const cm = inches => Math.round(inches * 2.54 * 10) / 10;
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// ---- 1. The brief ----
const kindOf = (category = '', title = '') => {
  const t = `${category} ${title}`.toLowerCase();
  if (/(shoe|sneaker|runner|boot|sandal|loafer|clog|slipper|footwear|trainer|cleat)/.test(t)) return 'footwear';
  if (/(plush|stuffed|teddy|stuffie|doll\b)/.test(t)) return 'plush';
  if (/(ring|necklace|bracelet|earring|pendant|anklet|brooch|jewel)/.test(t)) return 'jewelry';
  if (/(power ?bank|charger|speaker|earbud|headphone|bluetooth|wireless|battery|usb|led )/.test(t)) return 'electronics';
  if (/(bag|tote|backpack|duffel|pouch|wallet|purse)/.test(t)) return 'bag';
  if (/(cap|hat|beanie|headwear|visor|bucket)/.test(t)) return 'headwear';
  if (/(jacket|coat|parka|vest|outerwear|anorak|windbreaker)/.test(t)) return 'outerwear';
  if (/(pant|trouser|short|jean|legging|skirt|bottom|jogger)/.test(t)) return 'bottom';
  if (/(tee|shirt|hoodie|sweat|top|sweater|knit|polo|jersey|tank|dress)/.test(t)) return 'top';
  return 'other';
};

export function viewsFor(kind) {
  const hero = { id: 'hero', label: 'Three-quarter front', camera: 'three-quarter front view at eye level, the product centred and filling about 70% of the frame' };
  const second = ['top', 'bottom', 'outerwear'].includes(kind)
    ? { id: 'back', label: 'Back', camera: 'straight-on back view, the product centred and filling about 70% of the frame' }
    : { id: 'side', label: 'Side profile', camera: 'straight-on side profile view, the product centred and filling about 70% of the frame' };
  return [hero, second];
}

// What the renderer is told, as data (so it can be tested and shown) and as one prompt string.
export function specBrief(input, { title = '', productType = '' } = {}) {
  const p = normalizeTechPack(input);
  const sample = p.style.sampleSize || p.sizes[Math.floor(p.sizes.length / 2)] || '';
  const category = clip(p.style.category || productType, 120);
  const kind = kindOf(category, title || p.style.styleName);
  // the draft's "Default — confirm" is a note to the factory, not something to draw
  const parts = p.bom.map(r => ({ component: clip(r.component, 80), material: clip(r.material, 120), spec: clip(r.spec, 160), colour: clip(r.color, 60), placement: clip(r.placement, 80), notes: /^default\s*[—–-]\s*confirm\.?$/i.test(String(r.notes).trim()) ? '' : clip(r.notes, 120) }));
  // colourway notes read "upper · Seen in the photo — client to confirm" (a colour the product has, and where) or "… Suggested alternative" (a different colourway, not drawn)
  const colours = p.colorways.map(c => { const n = String(c.notes || ''), lead = n.split(' · ')[0].trim(), role = / · /.test(n) && !/^(seen in|suggested)/i.test(lead) ? clip(lead, 40) : '';
    return { name: clip(c.name, 60), code: clip(c.code, 30), hex: c.swatch || '', role, kind: /suggested alternative/i.test(n) ? 'alternative' : /seen in the photo/i.test(n) ? 'observed' : 'listed' }; });
  const measures = p.pom.map(r => { const raw = r.values?.[sample] ?? ''; const inches = parseIn(raw); return { code: r.code, name: clip(r.name, 80), raw, inches, cm: inches ? cm(inches) : null }; }).filter(m => m.inches);
  const ref = measures[0] || null;
  const proportions = ref ? measures.slice(1).map(m => ({ code: m.code, name: m.name, inches: m.inches, cm: m.cm, pctOfReference: Math.round(m.inches / ref.inches * 100) })) : [];
  const construction = p.construction.map(r => ({ area: clip(r.area, 60), detail: clip(r.detail, 200) }));
  // callouts carry the visible details (stitching, overlays, hardware); the first few are enough for a picture
  const details = p.sketches.flatMap(s => s.callouts.map(c => ({ label: clip(c.label, 60), spec: clip(c.spec, 160) }))).filter(c => c.label || c.spec).slice(0, 10);
  const artwork = p.artwork.map(a => ({ name: clip(a.name, 80), pantones: a.pantones.map(x => x.name || x.code || x.hex).filter(Boolean).slice(0, 4),
    placements: a.placements.map(pl => ({ label: clip(pl.label, 60), x: pl.x, y: pl.y, widthIn: pl.widthIn })).slice(0, 4) })).filter(a => a.name || a.placements.length);
  const labels = p.labels.map(l => ({ item: clip(l.item, 60), placement: clip(l.placement, 80) })).slice(0, 6);
  return { title: clip(title || p.style.styleName, 120), category, kind, sampleSize: sample, fit: clip(p.style.fitBlock, 120), fabricSummary: clip(p.style.fabricSummary, 200),
    parts, colours, reference: ref && { code: ref.code, name: ref.name, inches: ref.inches, cm: ref.cm }, proportions, construction, details, artwork, labels };
}

export function renderPrompt(brief, view = viewsFor(brief.kind)[0]) {
  const L = [];
  L.push(`Photorealistic studio product photograph of ${brief.title || 'a product'}${brief.category ? ` (${brief.category})` : ''}, ${view.camera}.`);
  L.push('Plain light-grey seamless background, soft diffused studio lighting with a gentle contact shadow, sharp focus, true-to-life material textures and accurate colour. No people, no text, no watermark, no props.');
  if (brief.fabricSummary) L.push(`Summary: ${brief.fabricSummary}.`);
  if (brief.fit) L.push(`Fit / last / block: ${brief.fit}.`);
  if (brief.parts.length) L.push('MATERIALS AND COLOURS. Build the product from exactly these parts and show each material\'s real surface (weave, grain, mesh, foam, rubber tread, stitching):\n' +
    brief.parts.slice(0, 16).map(r => `- ${r.component || 'Part'}: ${[r.material, r.spec].filter(Boolean).join(', ')}${r.colour ? `; colour ${r.colour}` : ''}${r.placement ? `; ${r.placement}` : ''}${r.notes ? `; ${r.notes}` : ''}`).join('\n'));
  const named = c => `${c.role ? c.role + ': ' : ''}${c.name}${c.code ? ` (${c.code})` : ''}${c.hex ? ` ${c.hex}` : ''}`, observed = brief.colours.filter(c => c.kind === 'observed');
  if (observed.length) L.push('COLOUR BLOCKING (these colours are all on the one product; use each where it is named): ' + observed.slice(0, 8).map(named).join('; ') + '.');
  else if (brief.colours.length) L.push('COLOURWAY: ' + brief.colours.filter(c => c.kind !== 'alternative').slice(0, 4).map(named).join('; ') + '. Show the first colourway.');
  if (brief.reference) L.push(`PROPORTIONS (size ${brief.sampleSize}). Reference: ${brief.reference.name} ${brief.reference.inches} in (${brief.reference.cm} cm) = 100%. ` +
    brief.proportions.slice(0, 14).map(m => `${m.name} ${m.inches} in = ${m.pctOfReference}%`).join('; ') + '. Keep these proportions true.');
  if (brief.construction.length) L.push('CONSTRUCTION:\n' + brief.construction.slice(0, 8).map(r => `- ${r.area}: ${r.detail}`).join('\n'));
  if (brief.details.length) L.push('VISIBLE DETAILS:\n' + brief.details.map(d => `- ${[d.label, d.spec].filter(Boolean).join(': ')}`).join('\n'));
  if (brief.artwork.length) L.push('BRANDING AND ARTWORK:\n' + brief.artwork.map(a => `- ${a.name || 'Artwork'}${a.pantones.length ? ` in ${a.pantones.join(', ')}` : ''}${a.placements.map(pl => `; ${pl.label || 'placed'} ${Math.round(pl.x * 100)}% from the left, ${Math.round(pl.y * 100)}% from the top${pl.widthIn ? `, ${pl.widthIn} in wide` : ''}`).join('')}`).join('\n'));
  L.push('Do not add any feature, logo, colour or material that is not listed above.');
  return L.join('\n').slice(0, 6000);
}

// ---- 2. The render ----
// Which image model draws it. OpenAI is the first adapter; with only the test fixture on, a plain placeholder is drawn so the flow can be exercised.
export function imageConfig(env = process.env) {
  if (env.CHECK_RENDER_DISABLED === 'true') return { provider: 'off', configured: false, model: null, note: 'switched off (CHECK_RENDER_DISABLED)' };
  // IMAGE_PROVIDER: unset or openai, both providers as their keys allow; google, Google only; anything else, none
  const want = env.IMAGE_PROVIDER || 'openai', google = env.IMAGE_FIXTURE || (env.AI_FIXTURE && !env.GEMINI_API_KEY) || !['openai', 'google'].includes(want) ? { configured: false } : googleImageConfig(env), openai = Boolean(env.OPENAI_API_KEY && want === 'openai');
  // which provider goes first for each kind of job (src/google-ai.js says why): edits with reference pictures to Google, pictures from words to OpenAI
  const pick = (want, dflt) => (want === 'google' && google.configured) || (!openai && google.configured) ? 'google' : want === 'openai' && openai ? 'openai' : dflt;
  const route = { edit: pick(env.IMAGE_EDIT_PROVIDER, google.configured ? 'google' : 'openai'), gen: pick(env.IMAGE_GEN_PROVIDER, openai ? 'openai' : 'google') };
  // a concept's picture from words, and artwork on a clear ground (graphics, motifs), go to Google first when it is connected: IMAGE_CONCEPT_PROVIDER
  // and IMAGE_ART_PROVIDER, else what the team chose on the Image models page (the running service only), else IMAGE_GEN_PROVIDER, else Google
  const own = (k, v) => pick(v || (env === process.env ? ROUTE_CHOICE[k] : '') || env.IMAGE_GEN_PROVIDER, google.configured ? 'google' : 'openai');
  route.concept = own('concept', env.IMAGE_CONCEPT_PROVIDER); route.art = own('art', env.IMAGE_ART_PROVIDER);
  // the newest image model, at high quality, unless the service says otherwise (IMAGE_MODEL, IMAGE_QUALITY); IMAGE_FALLBACK_MODEL is tried once if the first is refused as unknown
  if (openai) return { provider: 'openai', configured: true, model: env.IMAGE_MODEL || 'gpt-image-2.5-sunburst', quality: env.IMAGE_QUALITY || 'high', size: env.IMAGE_SIZE || '1024x1024', fallbackModel: env.IMAGE_FALLBACK_MODEL || 'gpt-image-1.5', google, route, openai: true };
  if (google.configured) return { provider: 'google', configured: true, model: google.model, quality: env.IMAGE_QUALITY || 'high', size: env.IMAGE_SIZE || '1024x1024', google, route: { edit: 'google', gen: 'google', concept: 'google', art: 'google' }, openai: false };
  if (env.IMAGE_FIXTURE || env.AI_FIXTURE) return { provider: 'fixture', configured: true, model: 'fixture', note: 'test placeholder, not a real image model' };
  return { provider: 'none', configured: false, model: null, note: 'no image model connected: checks compare the written spec with the photo' };
}
let ROUTE_CHOICE = {};
export const setImageRouteChoice = c => { ROUTE_CHOICE = c && typeof c === 'object' ? c : {}; };
// a real image model (not the test placeholder)
export const realImage = cfg => cfg?.provider === 'openai' || cfg?.provider === 'google';

const hexOf = v => { const m = /#?([0-9a-f]{6})\b/i.exec(String(v || '')); return m ? '#' + m[1].toLowerCase() : ''; };
export async function fixtureRender(brief, view) {
  const colour = hexOf(brief.colours[0]?.hex) || hexOf(brief.parts.map(p => p.colour).join(' ')) || '#8a8f98';
  const band = brief.parts.slice(0, 5).map((p, i) => `<rect x="${230 + i * 112}" y="560" width="96" height="48" rx="10" fill="${hexOf(p.colour) || '#c9ccd2'}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ececef"/><stop offset="1" stop-color="#cfd0d5"/></linearGradient></defs>
    <rect width="1024" height="1024" fill="url(#g)"/><ellipse cx="512" cy="760" rx="330" ry="34" fill="#00000022"/><rect x="190" y="330" width="644" height="400" rx="120" fill="${colour}"/>${band}
    <text x="512" y="900" font-family="sans-serif" font-size="30" text-anchor="middle" fill="#555">TEST RENDER · ${String(view.label).replace(/[<&>]/g, '')} · not an image model</text></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer();
}

// If the image model's name is refused (not known to this account yet), the same request is tried once on the fallback model, so a wrong name never stops the work.
async function withFallback(cfg, run) {
  try { return await run(cfg); }
  catch (e) {
    const fb = cfg.fallbackModel;
    if (fb && fb !== cfg.model && (e.status === 400 || e.status === 404) && /model|does not exist|not found|unknown|unsupported|quality/i.test(String(e.message))) {
      console.warn(JSON.stringify({ level: 'warn', msg: 'image model refused, using the fallback', model: cfg.model, fallback: fb }));
      return run({ ...cfg, model: fb, quality: ['xhigh', 'max'].includes(cfg.quality) ? 'high' : cfg.quality });
    }
    throw e;
  }
}
// The two ways every feature draws: a picture from words (openaiImage) and an edit of reference pictures (openaiEdit). Each goes to the provider
// cfg.route names first, and to the other one if that fails for any reason but a missing key (a refusal on content is not retried elsewhere).
const canGoogle = cfg => Boolean(cfg?.google?.configured), canOpenai = cfg => cfg?.openai !== false && Boolean(process.env.OPENAI_API_KEY);
// Google's account out of credit (402): said on Platform health, and for ten minutes OpenAI is asked first, so nobody waits on a refusal each time
let GOOGLE_OUT = { at: 0, why: '' };
export const googleCredit = () => (GOOGLE_OUT.at ? { ...GOOGLE_OUT } : null);
export const googleCreditAgain = () => { GOOGLE_OUT = { at: 0, why: '' }; };
async function across(first, runGoogle, runOpenai, cfg, what, info = {}) {
  if (first === 'google' && GOOGLE_OUT.at && Date.now() - GOOGLE_OUT.at < 6e5 && canOpenai(cfg)) first = 'openai';
  const order = first === 'google' ? [['google', runGoogle], ['openai', runOpenai]] : [['openai', runOpenai], ['google', runGoogle]];
  const can = { google: canGoogle(cfg), openai: canOpenai(cfg) }, todo = order.filter(([k]) => can[k]);
  if (!todo.length) throw new Error('No image model is connected');
  let last;
  for (const [k, run] of todo) {
    try { const t0 = Date.now(), out = await run(); info.by = k; info.ms = Date.now() - t0; if (k === 'google') googleCreditAgain(); if (Buffer.isBuffer(out)) Object.defineProperty(out, 'drawnBy', { value: (k === 'google' ? cfg?.google?.model : cfg?.model) || k, configurable: true }); if (k !== todo[0][0]) console.warn(JSON.stringify({ level: 'warn', msg: `image ${what}: ${todo[0][0]} failed, ${k} drew it` })); return out; }
    catch (e) { last = e; if (k === 'google' && (e.status === 402 || /credits are depleted/i.test(String(e.message)))) GOOGLE_OUT = { at: Date.now(), why: 'the Google AI account is out of credit' }; if (e.blocked) throw e; console.warn(JSON.stringify({ level: 'warn', msg: `image ${what}: ${k} failed`, status: e.status, err: String(e.message).slice(0, 200) })); }
  }
  throw last;
}
// A model on trial (src/image-trial.js): each picture the service really draws is offered to it with the same words and the same reference
// pictures, so the model on trial draws it too and the two are kept side by side. Not an edit inside a painted mask and not artwork on a
// clear ground (those stay with OpenAI either way). The job's name is read from which file asked, so no caller has to say.
let TRIAL = null;
export const setImageTrial = t => { TRIAL = t || null; };
const JOBS = { 'lab-concepts': 'Concept picture', 'lab-concept-routes': 'Concept picture', concept: 'Concept render', 'lab-views': 'On-model view', 'lab-view-routes': 'Graphic on a view', views: 'Product view', 'lab-flats-routes': 'Flats and picture', studio: 'Hero render', panels: 'Colourway', 'lab-prints': 'Print on a garment',
  'lab-shoe-draw-routes': 'Shoe drawing', 'lab-pattern-routes': 'Pattern picture', 'lab-library-routes': 'Technique sample', 'lab-studio-routes': 'Studio AI change', 'lab-art': 'Graphic', 'lab-image-trial-routes': 'Concept picture' };
const HERE = fileURLToPath(import.meta.url);
export function imageJob(stack = new Error().stack) {
  for (const line of String(stack || '').split('\n').slice(1)) { const m = /([\w-]+)\.js:\d+:\d+\)?$/.exec(line.trim()); if (!m || line.includes(HERE) || m[1] === 'check' || m[1] === 'telemetry' || /node:|node_modules/.test(line)) continue; return JOBS[m[1]] || (m[1] === 'server' ? 'Check render' : 'Picture'); }
  return 'Picture';
}
const offer = (kind, job, prompt, images, cfg, info, picture) => { try { TRIAL?.offer({ kind, job, prompt, images, size: cfg?.size || '1024x1024', by: info.by, byModel: info.by === 'google' ? cfg?.google?.model : cfg?.model, ms: info.ms, picture }); } catch { /* the trial never stops the work */ } };
// `job` (optional) names a choice of its own in cfg.route ('concept'). Artwork on a clear ground has its own too (cfg.route.art): Google draws only on
// a solid ground, so it is asked for one flat colour the artwork does not use, which is then cut out (src/clear-ground.js); one that did not come
// back on a flat ground counts as a failure, and OpenAI, which draws on a clear ground itself, is asked.
export async function openaiImage(prompt, cfg, { job = '' } = {}) {
  const label = TRIAL ? imageJob() : '', info = {}, clear = cfg?.background === 'transparent';
  const ground = clear ? groundFor(prompt) : null, google = clear ? async () => cutGround(await geminiImage({ prompt: onGround(prompt, ground), size: cfg.size, cfg: cfg.google }), ground) : () => geminiImage({ prompt, size: cfg.size, cfg: cfg.google });
  const out = await across(clear ? cfg?.route?.art || 'openai' : cfg?.route?.[job] || cfg?.route?.gen || 'openai', google, () => withFallback(cfg, c => openaiImageOnce(prompt, c)), cfg, 'from words', info);
  if (!clear) offer('words', label, prompt, [], cfg, info, out);
  return out;
}
// one picture from words, from the one provider named and no other (the graphic generator runs both side by side and falls back itself)
export async function imageFrom(provider, prompt, cfg) {
  if (provider === 'google') { if (!canGoogle(cfg)) throw Object.assign(new Error('No Google AI key is set'), { status: 0 }); return geminiImage({ prompt, size: cfg.size, cfg: cfg.google }); }
  if (!canOpenai(cfg)) throw Object.assign(new Error('No OpenAI key is set'), { status: 0 });
  return withFallback(cfg, c => openaiImageOnce(prompt, c));
}
// the same, naming the model too, from words or from pictures: one model against another on one brief (the Image models page), so nothing falls back
export async function pictureBy({ by, model, prompt, images = [] }, cfg) {
  if (by === 'google') { if (!canGoogle(cfg)) throw Object.assign(new Error('No Google AI key is set'), { status: 0 }); return geminiImage({ prompt, images, size: cfg.size, cfg: { ...cfg.google, model, fallbackModel: null } }); }
  if (!canOpenai(cfg)) throw Object.assign(new Error('No OpenAI key is set'), { status: 0 });
  const c = { ...cfg, model, fallbackModel: null }; return images.length ? openaiEditOnce({ images, prompt, cfg: c, mask: null }) : openaiImageOnce(prompt, c);
}
export const imageEngines = cfg => ({ openai: canOpenai(cfg) && cfg?.provider !== 'fixture', google: canGoogle(cfg) && cfg?.provider !== 'fixture' });
async function openaiImageOnce(prompt, cfg) {
  const res = await trackedFetch('imagegen', 'https://api.openai.com/v1/images/generations', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: cfg.model, prompt, size: cfg.size, quality: cfg.quality, n: 1, output_format: cfg.format || 'jpeg', ...(cfg.background ? { background: cfg.background } : {}) }), signal: AbortSignal.timeout(180000)
  });
  if (!res.ok) { const t = await res.text().catch(() => ''); throw Object.assign(new Error(`The image model refused the request (${res.status}): ${clip(t, 200)}`), { status: res.status }); }
  const j = await res.json(), item = j?.data?.[0];
  if (item?.b64_json) return Buffer.from(item.b64_json, 'base64');
  if (item?.url) { const r = await fetch(item.url); if (r.ok) return Buffer.from(await r.arrayBuffer()); }
  throw new Error('The image model returned no image');
}

// An edit with reference images: the images go in, the model redraws them as the prompt says. Used for the hero image and for renders guided by it.
export async function openaiEdit({ images, prompt, cfg, mask = null }) {
  // an edit inside a painted mask stays with OpenAI, the provider that takes a mask; transparent artwork too (Google draws on a ground)
  const first = mask || cfg?.background === 'transparent' ? 'openai' : cfg?.route?.edit || 'openai';
  const google = mask ? () => { throw Object.assign(new Error('Google takes no mask'), { status: 0 }); } : () => geminiImage({ prompt, images, size: cfg.size, cfg: cfg.google });
  const label = TRIAL ? imageJob() : '', info = {};
  const out = await across(first, google, () => withFallback(cfg, c => openaiEditOnce({ images, prompt, cfg: c, mask })), cfg, 'edit', info);
  if (!mask && cfg?.background !== 'transparent') offer('edit', label, prompt, images, cfg, info, out);
  return out;
}
// `mask` (optional) is a PNG the size of the first image: where it is transparent the model redraws, the rest it keeps
async function openaiEditOnce({ images, prompt, cfg, mask }) {
  const fd = new FormData();
  fd.append('model', cfg.model); fd.append('prompt', prompt); fd.append('size', cfg.size || '1024x1024'); fd.append('quality', cfg.quality || 'medium'); fd.append('n', '1'); fd.append('output_format', 'jpeg');
  const fidelity = process.env.IMAGE_INPUT_FIDELITY || (/^gpt-image-1/.test(String(cfg.model)) ? 'high' : ''); // the newer models do not take it
  if (fidelity && fidelity !== 'off') fd.append('input_fidelity', fidelity);
  images.slice(0, 4).forEach((b, i) => { const png = b[0] === 0x89 && b[1] === 0x50; fd.append('image[]', new Blob([b], { type: png ? 'image/png' : 'image/jpeg' }), `reference-${i + 1}.${png ? 'png' : 'jpg'}`); }); // artwork goes in as PNG, so its transparency survives
  if (mask) fd.append('mask', new Blob([mask], { type: 'image/png' }), 'mask.png');
  const res = await trackedFetch('imagegen', 'https://api.openai.com/v1/images/edits', { method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: fd, signal: AbortSignal.timeout(180000) });
  if (!res.ok) { const t = await res.text().catch(() => ''); throw Object.assign(new Error(`The image model refused the request (${res.status}): ${clip(t, 200)}`), { status: res.status }); }
  const j = await res.json(), item = j?.data?.[0];
  if (item?.b64_json) return Buffer.from(item.b64_json, 'base64');
  if (item?.url) { const r = await fetch(item.url); if (r.ok) return Buffer.from(await r.arrayBuffer()); }
  throw new Error('The image model returned no image');
}

// The render when an approved hero exists: the hero goes in as the reference, and the tech pack says what it must show.
export function guidedPrompt(brief, view) {
  return `The reference image is the approved picture of this product. Draw the same product as a photorealistic studio photograph, ${view.camera}.\nKeep its exact shape, proportions, materials, textures, colours and details. Where the tech pack below says something different from the reference image, follow the tech pack. Do not add any feature, logo, text, colour or material that is in neither the reference image nor the tech pack.\n\nTECH PACK:\n${renderPrompt(brief, view)}`.slice(0, 7000);
}

// Returns [{ view, label, buffer }]. Throws if the model fails; the caller decides whether the check goes on without a render.
export async function renderViews(brief, views, cfg = imageConfig(), hero = null) {
  if (!cfg.configured) return [];
  const out = [];
  for (const view of views) {
    const prompt = hero && realImage(cfg) ? guidedPrompt(brief, view) : renderPrompt(brief, view);
    const buffer = realImage(cfg) ? await timed('imagegen-render', () => hero ? openaiEdit({ images: [hero], prompt, cfg }) : openaiImage(prompt, cfg)) : await fixtureRender(brief, view);
    out.push({ view: view.id, label: view.label, buffer, prompt });
  }
  return out;
}

// ---- 3. The comparison ----
export const ATTRIBUTES = ['product-type', 'silhouette', 'proportions', 'materials', 'colours', 'construction', 'branding'];
const MATCH = ['match', 'close', 'differs', 'cannot-tell'];
const FIELDS = ['bom', 'pom', 'colorways', 'construction', 'artwork', 'labels', 'style', 'prompt'];
export const VERDICT_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['score', 'verdict', 'summary', 'attributes', 'discrepancies'],
  properties: {
    score: { type: 'integer', description: '0-100: how closely the product the pack describes matches the photo and the prompt' },
    verdict: { type: 'string', enum: ['resembles', 'partly', 'does-not-resemble', 'cannot-judge'] },
    summary: { type: 'string', description: 'Two sentences for a person: what matches and what does not' },
    attributes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['key', 'match', 'note'], properties: { key: { type: 'string', enum: ATTRIBUTES }, match: { type: 'string', enum: MATCH }, note: { type: 'string' } } } },
    discrepancies: { type: 'array', maxItems: 8, items: { type: 'object', additionalProperties: false, required: ['severity', 'field', 'title', 'detail', 'suggestion'],
      properties: { severity: { type: 'string', enum: ['high', 'medium', 'low'] }, field: { type: 'string', enum: FIELDS }, title: { type: 'string' }, detail: { type: 'string' }, suggestion: { type: 'string' } } } }
  }
};

export const scoreLabel = score => (score >= 75 ? 'resembles' : score >= 50 ? 'partly' : 'does-not-resemble');
export function normalizeVerdict(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const score = Math.max(0, Math.min(100, Math.round(Number(r.score) || 0)));
  const verdict = ['resembles', 'partly', 'does-not-resemble', 'cannot-judge'].includes(r.verdict) ? r.verdict : scoreLabel(score);
  const seen = new Set();
  const attributes = (Array.isArray(r.attributes) ? r.attributes : []).filter(a => ATTRIBUTES.includes(a?.key) && !seen.has(a.key) && seen.add(a.key))
    .map(a => ({ key: a.key, match: MATCH.includes(a.match) ? a.match : 'cannot-tell', note: clip(a.note, 400) }));
  const discrepancies = (Array.isArray(r.discrepancies) ? r.discrepancies : []).slice(0, 8).map(d => ({ severity: ['high', 'medium', 'low'].includes(d?.severity) ? d.severity : 'medium',
    field: FIELDS.includes(d?.field) ? d.field : 'style', title: clip(d?.title, 120), detail: clip(d?.detail, 500), suggestion: clip(d?.suggestion, 300) })).filter(d => d.title || d.detail);
  return { score, verdict, summary: clip(r.summary, 600), attributes, discrepancies };
}

const SYSTEM = `You are an independent reviewer of apparel and footwear tech packs. You did not write this pack and you did not draft it.
You are given: (A) the client's reference photo or photos, (B) the client's prompt, (C) renders drawn by an image model from the tech pack alone, and (D) the written spec the renders were drawn from. The image model never saw the photo.
Judge whether the tech pack, as written, would produce the product in the photo and the prompt.
Rules:
- Compare product type, silhouette, proportions, materials and textures, colours, construction details and branding/placement.
- Do not penalise the photo's pose, background, lighting, crop or quality, or the render's artistic finish. Image models make small mistakes: only report a difference that points at something the pack says or leaves out, and name the pack field (bom, pom, colorways, construction, artwork, labels, style) and the row.
- When something cannot be seen in the photo or the render, use "cannot-tell" instead of guessing.
- If there are no renders, compare the written spec (D) with the photo and say so in the summary.
- Score 90-100: a factory would build the same product. 75-89: resembles, with fixable details. 50-74: partly, a visible feature or material is wrong. Below 50: a different product.
- Be specific and short. The reader is a production manager deciding whether to publish.`;

// When the render was guided by an approved hero image (itself made from the photo) the reviewer is told so: the render now carries the photo's look,
// and what the pack adds or contradicts is what shows up as a difference.
const SYSTEM_GUIDED = SYSTEM + `
Note on (C): these renders were drawn from an approved reference picture of the product (made from the client's photo) together with the tech pack. They should look like the photo. Where the pack says something the photo does not show (another material, colour, detail or proportion), the render follows the pack, so report that as a discrepancy and name the pack row. Also report anything in the render that the written spec (D) does not mention, because the pack is missing it.`;

export async function callJson(system, content, { model = CHECK_MODEL(), maxTokens = 3000, schema = VERDICT_SCHEMA } = {}) {
  const client = new Anthropic();
  const base = { model, max_tokens: maxTokens, system, messages: [{ role: 'user', content }] };
  let response;
  try {
    response = await client.beta.messages.create({ ...base, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', output_config: { effort: 'medium', format: { type: 'json_schema', schema } } });
  } catch (e) {
    if (!(e instanceof Anthropic.BadRequestError)) throw e;
    response = await client.messages.create({ ...base, system: system + '\n\nRespond with a single JSON object matching this JSON schema and nothing else:\n' + JSON.stringify(schema) });
  }
  if (response.stop_reason === 'refusal') throw new Error(`Model declined (${response.stop_details?.category || 'policy'})`);
  const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return { obj: JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)), model: response.model || model };
}

function fixtureVerdict(brief, { renders }) {
  // test hook: a [worse] marker makes the fixture reviewer score the pack lower, so the exchange's "take it back" path can be tested
  if (brief.parts.some(p => /\[worse\]/i.test(`${p.notes} ${p.spec}`))) return { score: 35, verdict: 'does-not-resemble', summary: 'Test verdict: the change made the pack match the photo less.',
    attributes: ATTRIBUTES.map(key => ({ key, match: key === 'materials' ? 'differs' : 'match', note: 'Test fixture.' })),
    discrepancies: [{ severity: 'high', field: 'bom', title: 'A BOM finish reads differently from the photo', detail: 'Test fixture: the first BOM row carries a worse marker.', suggestion: 'Undo the last change.' }] };
  // test hook: a BOM note containing [needs-fix] makes the fixture reviewer find a problem, so the hand-back flow can be exercised end to end
  if (brief.parts.some(p => /\[needs-fix\]/i.test(`${p.notes} ${p.spec}`))) return { score: 58, verdict: 'partly', summary: 'Test verdict: the written finish does not match the photo.',
    attributes: ATTRIBUTES.map(key => ({ key, match: key === 'materials' ? 'differs' : 'match', note: key === 'materials' ? 'Test fixture: a BOM row carries a needs-fix marker.' : 'Test fixture: no difference found.' })),
    discrepancies: [{ severity: 'high', field: 'bom', title: 'A BOM finish reads differently from the photo', detail: 'Test fixture: the first BOM row carries a needs-fix marker.', suggestion: 'Reconcile the first BOM row.' }] };
  // test hooks: [stuck] stays at 62 whatever is changed; [climb] gains 12 points for every "+" in the first material's notes, up to 95
  if (/\[stuck\]/i.test(brief.fabricSummary || '')) return { score: 62, verdict: 'partly', summary: 'Test verdict: still not close enough to the photo.', attributes: ATTRIBUTES.map(key => ({ key, match: key === 'colours' ? 'differs' : 'close', note: 'Test fixture.' })),
    discrepancies: [{ severity: 'high', field: 'bom', title: 'The colour blocking differs from the photo', detail: 'Test fixture: this verdict never improves.', suggestion: 'Try a different fix.' }] };
  if (/\[climb\]/i.test(brief.fabricSummary || '')) { const n = (String(brief.parts[0]?.notes || '').match(/\+/g) || []).length, sc = Math.min(95, 60 + 12 * n);
    return { score: sc, verdict: scoreLabel(sc), summary: `Test verdict: ${sc >= 90 ? 'a factory would build the same product' : 'closer, but not there yet'}.`, attributes: ATTRIBUTES.map(key => ({ key, match: sc >= 90 ? 'match' : 'close', note: 'Test fixture.' })),
      discrepancies: sc >= 90 ? [] : [{ severity: 'medium', field: 'bom', title: 'A detail still reads differently from the photo', detail: 'Test fixture: keep improving.', suggestion: 'Change the first material again.' }] }; }
  const score = Number(process.env.CHECK_FIXTURE_SCORE) || 82, first = brief.parts[0];
  return { score, verdict: scoreLabel(score), summary: `Test verdict: ${renders.length ? 'the render' : 'the written spec'} resembles the photo with a few fixable details.`,
    attributes: ATTRIBUTES.map(key => ({ key, match: key === 'materials' ? 'close' : 'match', note: key === 'materials' && first ? `${first.component || 'First part'} reads as ${first.material || 'the listed material'}; check its finish against the photo.` : 'Test fixture: no difference found.' })),
    discrepancies: score < 75 ? [{ severity: 'high', field: 'bom', title: 'Test discrepancy', detail: 'The fixture score is below 75, so one difference is reported.', suggestion: 'Check the first BOM row against the photo.' }] : [] };
}

export async function compareToPhoto({ photos = [], promptText = '', renders = [], brief, guided = false }) {
  if (!photos.length && !clip(promptText, 10)) return { verdict: normalizeVerdict({ score: 0, verdict: 'cannot-judge', summary: 'There is no photo or prompt to compare the pack with.' }), model: null };
  if (process.env.AI_FIXTURE) return { verdict: normalizeVerdict(fixtureVerdict(brief, { renders })), model: 'fixture' };
  const content = [{ type: 'text', text: `(A) The client's reference photo${photos.length === 1 ? '' : 's'}:` }];
  for (const url of photos.slice(0, 2)) { const b = dataUrlToImageBlock(url); if (b) content.push(b); }
  if (!photos.length) content.push({ type: 'text', text: '(no photo was kept on this pack)' });
  content.push({ type: 'text', text: `(B) The client's prompt:\n${clip(promptText, 1500) || '(none)'}` });
  if (renders.length) {
    content.push({ type: 'text', text: '(C) Renders drawn from the tech pack alone:' });
    for (const r of renders.slice(0, 2)) { content.push({ type: 'text', text: `Render: ${r.label}` }); content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: r.buffer.toString('base64') } }); }
  } else content.push({ type: 'text', text: '(C) No render is available.' });
  content.push({ type: 'text', text: `(D) The written spec:\n${renderPrompt(brief)}` });
  const { obj, model } = await timed('anthropic', () => callJson(guided ? SYSTEM_GUIDED : SYSTEM, content));
  return { verdict: normalizeVerdict(obj), model };
}

// ---- The whole check ----
// Photos are the pack's own reference pictures: the first ones, preferring those labelled as reference photos.
// The pictures the check holds the render up against. A graphic the client uploaded (a logo, lettering) is never a picture of the product, even if it sits in a sketch
// slot, so it is left out; a real photo comes first, and a concept render (the front view of a pack drawn from a description) is used when there is no real photo.
export function referencePhotos(input) {
  const p = normalizeTechPack(input);
  const graphics = new Set((p.artwork || []).map(a => a.image).filter(Boolean));
  const usable = p.sketches.filter(s => s.image && !graphics.has(s.image));
  const concept = s => /concept render/i.test(s.label || '');
  const real = usable.filter(s => !concept(s));
  return [...real.filter(s => /reference|photo/i.test(s.label)), ...real.filter(s => !/reference|photo/i.test(s.label)), ...usable.filter(concept)].map(s => s.image).slice(0, 2);
}

export async function runSpecCheck({ pack, product = {}, promptText = '', cfg = imageConfig(), hero = null }) {
  const brief = specBrief(pack, { title: product.title, productType: product.product_type });
  const views = viewsFor(brief.kind).slice(0, Math.max(1, Math.min(2, Number(process.env.CHECK_VIEWS) || 1)));
  let renders = [], renderStatus = cfg.configured ? 'rendered' : 'none', renderError = null;
  if (cfg.configured) {
    try { renders = await renderViews(brief, views, cfg, hero); } catch (e) { renders = []; renderStatus = 'failed'; renderError = clip(e.message, 300); }
  }
  const { verdict, model } = await compareToPhoto({ photos: referencePhotos(pack), promptText, renders, brief, guided: Boolean(hero) });
  return { brief, views, renders, renderStatus, renderError, verdict, provider: cfg.provider, imageModel: cfg.model, checkModel: model };
}
