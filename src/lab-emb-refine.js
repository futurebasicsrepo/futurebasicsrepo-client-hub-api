// Refine an embroidery with AI: Claude looks at the artwork next to its sew-out (what the machine will make, src/lab-sewout.js), with the stitch
// numbers, the threads, the review and the settings, and the person's own words when they give them ("the M outline is ragged, keep the clouds
// white"). It answers as a digitiser would: what it sees, the settings and thread changes that fix it, and, where only the artwork can fix
// it (detail too small to sew, a gradient, lines too thin for the size), how the image model should redraw the artwork. The route
// (POST /v1/lab/studio/embroidery/refine) applies all of it and digitizes again.
import { digitizeOptions, cleanInkMap } from './lab-digitize.js';

const NUM = { type: ['number', 'null'] };
export const REFINE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['look', 'changes', 'settings', 'threads', 'redraw', 'widthIn'],
  properties: {
    look: { type: 'string', description: 'What is wrong with the sew-out against the artwork, in a few plain sentences a client understands. Name the parts (the M, the clouds, the rays).' },
    changes: { type: 'array', items: { type: 'string' }, description: 'Each change you make, in a few plain words ("fill rows 0.4 mm apart: lighter, less stiff").' },
    settings: { type: 'object', additionalProperties: false, required: ['rowMm', 'satinSpacingMm', 'stitchMm', 'fillAngle', 'pullMm', 'minColumnMm', 'satinMaxMm', 'trimMm', 'maxThreads', 'smoothMm', 'underlay'],
      properties: { rowMm: NUM, satinSpacingMm: NUM, stitchMm: NUM, fillAngle: NUM, pullMm: NUM, minColumnMm: NUM, satinMaxMm: NUM, trimMm: NUM, maxThreads: NUM, smoothMm: NUM, underlay: { type: ['boolean', 'null'] } },
      description: 'Only the settings to change; null leaves one as it is.' },
    threads: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['thread', 'to'], properties: { thread: { type: 'string', description: 'The thread\'s colour as listed, #rrggbb' }, to: { type: 'string', description: '"skip" to leave it unsewn, or #rrggbb: another thread in the design merges the two, any other colour recolours it' } } } },
    redraw: { type: 'string', description: 'Only when the settings cannot fix it: what the image model should change in the artwork, one short instruction ("thicken the white outline round the M to twice its width; drop the thin rays under the S"). Empty when not needed.' },
    widthIn: NUM,
  },
};

export const REFINE_SYSTEM = `You are a senior embroidery digitiser at Future Basics, a clothing studio. You see a client's artwork and the sew-out our digitizer made from it (thread drawn stitch by stitch on the garment), with its numbers, threads, settings and an automatic review.
Find what makes the sew-out worse than the artwork, and fix it with the controls below. Judge it as a production digitiser would: shapes that lost their edges, outlines too thin or ragged, satin running the wrong way, fills too dense (stiff, puckering) or too open (fabric showing), details too small to sew at this size, colours merged or wrong, lettering closing up, too many colour changes or trims.
Controls (only these):
- rowMm: fill row spacing, 0.25-1 (0.4 standard, 0.35 dense, 0.45-0.5 light). satinSpacingMm: satin density, 0.12-0.6 (0.2 standard). stitchMm: fill stitch length, 2-6. fillAngle: 0-179. pullMm: pull compensation, 0-0.6 (0.2 knits, 0.4 fleece). minColumnMm: thinnest satin column, 0-2 (1 standard; thinner lines are sewn this wide). satinMaxMm: widest satin before it is fill, 2-10. trimMm: jumps longer than this are trimmed, 1-12. maxThreads: 1-15. smoothMm: edge clean-up, 0-1 (0.3 standard; higher smooths a rough scan). underlay: true or false.
- widthIn: the design's width in inches, only if the size itself is the problem (and never past what the client asked unless they asked).
- threads: leave a thread out ("skip"), sew it as another thread already in the design, or recolour it.
- redraw: when only the artwork can fix it (a detail under 1 mm at this size, a gradient or texture, lines too thin to hold), one short instruction for the image model to redraw the artwork. Keep the design itself: the same words spelled the same, the same layout, colours and character. Never add a brand, a logo or words that are not there.
When the client says what they want, do that first; explain plainly if something they ask for will not sew well and what you did instead. Change only what helps. If it already sews well, say so and change nothing.`;

// the facts Claude reads beside the pictures
export function refineFacts({ r, settings = {}, widthIn, prompt = '', inkMap = {} }) {
  const items = (r.review?.items || []).filter(i => i.level !== 'ok').map(i => `- [${i.level}] ${i.text}`).join('\n') || '- nothing flagged';
  const threads = (r.threads || []).map((t, i) => `${i + 1}. ${t.hex}${t.pantone ? ` (${t.pantone})` : ''}: ${t.stitches} stitches, ${t.shapes || 0} shapes (${t.satin || 0} satin, ${t.fill || 0} fill)`).join('\n');
  const kept = Object.fromEntries(Object.entries(settings).filter(([k]) => ['rowMm', 'satinSpacingMm', 'stitchMm', 'fillAngle', 'pullMm', 'minColumnMm', 'satinMaxMm', 'trimMm', 'maxThreads', 'smoothMm', 'underlay', 'garment'].includes(k)));
  return `The design: ${widthIn} in wide (${r.widthMm} × ${r.heightMm} mm), ${r.stitches} stitches, ${r.stats?.trims ?? 0} trims, about ${Math.round(r.stats?.minutes || 0)} min to sew.
Threads, in sewing order:
${threads}
${Object.keys(inkMap).length ? `Thread edits already made: ${JSON.stringify(inkMap)}\n` : ''}Settings now: ${JSON.stringify(kept)}
The automatic review (score ${r.review?.score ?? '?'} / 100):
${items}
${prompt ? `The client asks: "${prompt}"` : 'The client gave no words: find what to fix yourself.'}`;
}

// Claude's answer, held to what the controls take. → { look, changes, settings (only the changed ones), inkMap, redraw, widthIn }
export function cleanRefine(a = {}, { inks = [] } = {}) {
  const raw = Object.fromEntries(Object.entries(a.settings || {}).filter(([, v]) => v !== null && v !== undefined));
  const settings = digitizeOptions(raw); delete settings.inkMap;
  const hexes = new Set(inks.map(h => String(h).toLowerCase()));
  const inkMap = cleanInkMap(Object.fromEntries((a.threads || []).filter(t => hexes.has(String(t?.thread || '').toLowerCase())).map(t => [t.thread, t.to]))) || {};
  const w = Number(a.widthIn);
  return { look: String(a.look || '').replace(/\s+/g, ' ').trim().slice(0, 900), changes: (a.changes || []).map(c => String(c).replace(/\s+/g, ' ').trim().slice(0, 200)).filter(Boolean).slice(0, 10),
    settings, inkMap, redraw: String(a.redraw || '').replace(/\s+/g, ' ').trim().slice(0, 500), widthIn: Number.isFinite(w) && w >= .5 && w <= 16 ? Math.round(w * 100) / 100 : null };
}

// The stand-in for Claude in tests and with no key: reads the client's words for the common asks, else fixes what the review flags.
export function fixtureRefine({ r, prompt = '' }) {
  const p = String(prompt).toLowerCase(), settings = {}, changes = [], threads = [];
  if (/dens|solid|more stitch|thick fill/.test(p)) { settings.rowMm = .3; settings.satinSpacingMm = .16; changes.push('fill and satin denser'); }
  if (/light|stiff|fewer stitch|open/.test(p)) { settings.rowMm = .45; changes.push('fill lighter'); }
  if (/fewer colou?r|less colou?r/.test(p)) { settings.maxThreads = Math.max(2, (r.threads?.length || 4) - 2); changes.push('fewer thread colours'); }
  if (/thick|thin|outline|ragged/.test(p)) { settings.minColumnMm = 1.2; changes.push('thinnest column 1.2 mm'); }
  if (/drop|remove|leave out/.test(p) && r.threads?.length > 1) { const t = r.threads.slice().sort((a, b) => a.stitches - b.stitches)[0]; threads.push({ thread: t.hex, to: 'skip' }); changes.push(`left out ${t.hex}`); }
  if (!changes.length) for (const i of (r.review?.items || []).filter(x => x.level !== 'ok' && x.fix)) for (const [k, v] of Object.entries(i.fix)) if (k !== 'widthIn' && !(k in settings)) { settings[k] = v; changes.push(`${k} ${v}`); }
  const redraw = /redraw|clean ?up|simplif/.test(p) ? 'simplify the smallest details and thicken thin lines' : '';
  return { look: prompt ? `Done as asked: ${prompt}` : 'The review flags what to fix; I applied its fixes.', changes, settings, threads, redraw, widthIn: null };
}
