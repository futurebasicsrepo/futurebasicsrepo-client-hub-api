// A product engineered from the client's own concept or drawing, rather than from the library: Claude reads the picture (a render, a photo, a
// sketch with its views and written sizes) and lays out every part in the engine's own terms, so the result is checked, wired, costed and
// certified like any other. Then it is shown what it made beside the picture, with what the engine finds wrong, and asked for changes, until
// the two match and the checks are clear.
//   composeAssembly({ concept, photo, ask, rounds, onStep, until }) → { status: 'clear' | 'needs-work' | 'not-a-product', spec, eng, rounds, match, read, why }
//     ask(system, content, { onText }) → the answer, a JSON object; onText is called with the text so far when the answer is streamed
//     from, change: an assembly there is already and what the client wants different about it, in words: only the changes are asked for
//     onStep({ step: 'reading' | 'parts' | 'checking' | 'refining', n, parts, names, bad, match }) as it goes: `parts` are those laid out so far,
//     so a page can draw the product as it is built
//   askStreaming({ model, maxTokens, onUsage }) → such an ask, on the Anthropic SDK; onUsage is given each answer's tokens
//   usageCents(tokens) → about what they cost us
// The library (ARCHES) is what it learns the level of detail from: the product nearest the concept goes in as a worked example.
import Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';
import { MARKS, MARK_HOWS, MARK_ICONS, archetype, cleanAssembly, engineer, extentOf, guessArch, cellOf, ARCHES, RESINS, PROCESSES, FINISHES, FIXES, SHAPES, ELEC } from './lab-assembly.js';
import { isoPicture } from './lab-parts-mesh.js';
import { rounded } from './lab-forms.js';
import { CHECK_MODEL } from './check.js';
// a bought-in electronic part's price: its list price, a cell's from its capacity (a pouch sized and priced as the starting points do, 18650s by the cell)
const priceOf = p => p.cost ?? (p.elec.kind === 'battery' ? cellOf(p.elec.mah || 1000).cost : p.elec.kind === 'li18650' ? Math.round(Math.max(1, (p.elec.mah || 3000) / 3000) * 170) / 100 : ELEC[p.elec.kind]?.cost);
export const MATCH = 88; // how close to the picture is close enough, out of 100

// ---- what a part is written as ----
const list = o => (Array.isArray(o) ? o : Object.keys(o)).join(' | ');
const FORMAT = `A part is a JSON object. Leave out any field that does not apply or is the default; write compact JSON on one line per part.
{"id": short, unique, lowercase letters digits dashes; "name": what a factory calls it;
 "shape": ${list(SHAPES)};
 "size": [x, y, z] its box in the world, mm; "at": [x, y, z] the centre of that box, mm;
 "axis": x | y | z (default z): the way a round part or a housing runs, and a plate's thickness;
 "wall", "open": + | -  for a shell (a rounded box, open on one side), a cup (the same, round or oval) and a ring (a tube, open both ends): wall in mm, and which end along the axis is open;
 "r": the corner radius of a box, shell or board seen along its axis; "crown": {"r": mm} rounds over the edge of a housing's closed end (use it on nearly every visible housing: sharp edges look like a prototype);
 "form": a curved shape, see below;
 "resin": ${list(RESINS)};
 "process": ${list(PROCESSES)};
 "finish": ${list(FINISHES)};
 "colour": "#rrggbb"; "look": soft | satin | panel | polished | lacquer | rubber | leather | knit | mesh | perforated | walnut | key | keymetal | knob | knurled
   (key, keymetal: a cap a finger presses, dished; knob: a knurled knob with a pointer, plastic or metal by its resin; knurled: the same without the pointer, for a thumb screw or a grip; knit: speaker cloth; mesh: woven wire; perforated: a sheet of small holes; panel: a broad anodised face; satin and polished: bare metal);
 "draft": degrees, "undercuts": number, for a moulded or cast part;
 "qty", "spots": [[dx, dy, dz], …] the other pieces of a part there is more than one of, from the first (qty − 1 of them): use these for feet, screws, identical keys and knobs rather than writing each part out;
 "fix": ${list(FIXES)}; "fixQty": number of screws; "order": assembly order from 1;
 "parent": the id of the housing or board it sits in or on; "through": [ids] the parts it passes through (a key through its cover, a shaft through a panel): the opening is cut for it;
 "bosses": [{"at": [x, y, z] the free end from the housing's own centre, "d": screw diameter}] on a shell or cup;
 "holes": [{"at": from the part's centre, "size": [x, y, z], "axis", "round": true}] openings nothing passes through; "lip": {"into": id} on the half of a housing that locates in the other;
 "dir": [x, y, z] unit vector it comes away along in the exploded view, "lvl": 0–6 how far;
 "elec": {"kind": see below, "mah": for a battery} for an electronic part, at a real part's size: leave out resin and process. The size listed is the usual one; a speaker, battery, display, motor or board may be another size that is really sold;
 "marks": [{"kind": ${list(MARKS)}, "face": +x | -x | +y | -y | +z | -z, "at": [right, up] mm from the middle of that side as someone facing it sees it, "h": height mm, "w": width mm (line, bar, ring, grille; how thick a path is), "pts": [[right, up], …] mm from "at" for a path (a waveform on a display, a drawn emblem; "fill": true for a solid shape), "icon": ${list(MARK_ICONS)}, "text", "how": ${list(MARK_HOWS)}, "colour", "spot": which piece, 0 first}];
 "cost": $ for a bought-in part that is not electronic}

Curved shapes ("form"; use with shape box or cyl; the coordinates are mm from the part's "at"; give an estimated size too, the true one is worked out):
 {"kind": "turn", "axis": "z", "pts": [[radius, along], …], "oval": [1, 1]}: a closed outline turned round the axis; a third number on a point rounds that corner: [radius, along, r]. For a hollow part, go up the outside and back down the inside. A bun foot: [[0,-4],[9,-4,2],[12,2,3],[10,4,1],[0,4]]. A flared stand: [[0,-30],[22,-30,1],[22,-27,2],[9,-10,14],[8,20,4],[14,30,2],[0,30]]. A hollow capsule head 2 mm thick, open below: [[28,-40],[30,-40],[30,12,28],[0,40],[0,38],[28,12,26]].
 {"kind": "sweep", "path": [[x, y, z], …], "sec": [w, t], "r": corner radius of the section, "up": [x, y, z] the way w lies, "taper": [[0–1 along, scale w, scale t], …], "closed": true, "ends": "round"}: a section carried along a smooth curve through the points (give 5–12, closer together where it bends): a yoke, a handle, an arm, a cable, a headband, a seal round an edge. A U-shaped yoke in flat bar: {"kind":"sweep","path":[[-38,0,40],[-38,0,0],[-34,0,-18],[-20,0,-30],[0,0,-34],[20,0,-30],[34,0,-18],[38,0,0],[38,0,40]],"sec":[14,3.5],"r":1.2,"up":[0,1,0]}.

Electronic kinds, with each one's size in mm: ${Object.entries(ELEC).map(([k, e]) => `${k} (${e.name}, ${e.size.join('×')})`).join('; ')}. A battery's size follows its capacity: ${[400, 1000, 2000, 4000].map(m => `${m} mAh ${cellOf(m).size?.join('×') || ''}`).join(', ')}.`;

export const COMPOSE_SYSTEM = `You are a senior product design engineer. A client brings a product of their own, as a picture (a render, a photograph, or a drawing, often a pencil sketch with a front and a side view and sizes written on it) and a few words. You engineer that product: every part it is made of, modelled at real size, ready for a factory to quote. It is shown to the client in 3D straight away, so it has to look like their product, finished, and not like a prototype of boxes.

How to work
1. Read the picture. On a drawing, take the written sizes as given and work out the rest in proportion; the views are the same object. Where two written sizes do not agree with the drawing's proportions, keep both sizes and share out the difference. On our measured sheet the faint squares are 10 mm. On a render or photo, judge the size from what the product is and what a hand would do with it. Count things exactly: keys, knobs, holes, feet, ports. Note where each sits as a share of the face it is on, every radius, taper and curve, and each colour.
2. Decide how it is built: where the housing splits, how it closes, what is inside, how each part is held.
3. Lay out every part: housings and covers, everything visible (each knob, key, window, ring, grille, badge, port and foot), what does the work inside, the board and every electronic part, and the fasteners. A real product of this kind has 15 to 45 kinds of part. Make the outside right first: it is what the client knows.

The space
- Millimetres. z is up and z = 0 is what the product stands on. The front, the side the user faces, is −y; the right as they see it is +x. A flat handheld or desktop thing whose controls are on top lies with those controls facing +z, and the edge nearest the user is −y.
- A round part (cyl, cup, ring) is round across its axis. size is always the world box, whatever the axis.

What the engine checks (it measures the real shapes)
- No two parts share space. A part that goes through a wall, cover or plate lists that part in "through"; one that only meets a wall stops at its face. Openings are cut in plain shapes (box, cyl, shell, cup, ring), not in a part with a form: there, leave room in the curve itself, make that length a plain shape, or stop the other part at its surface. The lower and the upper half of a housing meet at a parting line and do not overlap.
- Nothing floats: every part has at least one face, foot or screw against (0 to 0.5 mm from) the part that holds it.
- What sits in a housing has the housing as parent and clears its side walls by 0.5 mm or more; it still rests on or is screwed to something.
- A knob or key sits on its shaft or switch face to face; one does not go into the other. What is on a board has the board as parent and stands on its surface: at z = board centre + half its thickness + half the part's height.
- A socket (USB-C, jack, DC, mains) reaches the outside wall: its outer face level with the outside, "through" the housing.
- Walls: 1.5–3 mm in ABS, PC and PC/ABS, 1–2.5 mm die cast. Draft 1° or more, 3° on a texture.
- A screw is its own part (a cyl named "Screw, M2 × 6", with qty and spots), lying through what it holds and into the boss (in "bosses") or part that takes its thread. A part fixed by screws gives fixQty, and the two numbers agree.
- Something that uses power has a battery, a supply or a socket to feed it; a radio is not shut in metal, and is 5 mm or more from the battery.

What makes it look finished
- Radii and crowns on every visible housing as the picture has them. Curved parts as "form", never a stack of cylinders or a box standing in for a curve.
- Every switch and encoder has its key or knob, through the cover with 0.2–0.3 mm round it, standing proud as the picture shows. Symbols, scales and labels in "marks" where the picture has them or a real one would.
- A display has its clear window or lens in front, flush with the face; an indicator has its light pipe; what a display shows in the picture is drawn on its window in marks, "lit"; speaker openings are a "grille" mark on the housing in front of the driver; ports have their openings; there are feet.
- The colours and materials of the picture. A pencil drawing has none: choose ones that suit the product.

${FORMAT}

The answer to a new product is one JSON object and nothing else:
{"product": true, "kind": "electronics" | "goods", "age": "0+" | "3+" | "8+" | "14+", "read": "what the picture shows: the kind of thing, its size and where that came from, and the features that make it itself, counted", "why": "two sentences for the client: how it is built and why", "parts": [ … ]}
If the picture and words show nothing that is made of parts, answer {"product": false, "why": "one sentence"}.

You are then shown what you made, drawn from its parts, beside the client's picture, with what the engine finds wrong. Answer with changes only, one JSON object and nothing else:
{"match": 0–100 how close what you were shown is to the client's product (outline, proportions, count and place of features, colours), "look": "the biggest differences that are left, most visible first", "parts": [ parts that are new, or that change: the id and only the fields that change ], "drop": [ ids to take out ]}`;

// ---- a library product as an example: its parts as an answer would write them ----
const near = (a, b) => Math.abs(a - b) < .011;
// an outline or a path with the points that say nothing taken out
function thin(P, tol) { if (P.length < 4) return P; let k = 0, d = 0; const a = P[0], b = P.at(-1), ab = b.map((v, i) => v - a[i]), L = ab.reduce((s, v) => s + v * v, 0); P.forEach((q, i) => { if (!i || i === P.length - 1) return; const u = L ? Math.max(0, Math.min(1, q.reduce((s, v, j) => s + (v - a[j]) * ab[j], 0) / L)) : 0, e = Math.hypot(...q.map((v, j) => v - a[j] - ab[j] * u)); if (e > d) { d = e; k = i; } }); return d <= tol ? [a, b] : [...thin(P.slice(0, k + 1), tol).slice(0, -1), ...thin(P.slice(k), tol)]; }
export function plainPart(p) {
  const q = { id: p.id, name: p.name, shape: p.shape }; if (p.axis !== 'z') q.axis = p.axis; q.size = p.size; q.at = p.at;
  for (const k of ['wall', 'open']) if (p[k] != null) q[k] = p[k]; if (p.r && !p.form) q.r = p.r;
  for (const k of ['crown', 'look']) if (p[k]) q[k] = p[k];
  if (p.form) { const f = p.form, big = Math.max(...p.size), tol = Math.max(.12, big * .006); q.form = f.kind === 'turn' ? { kind: 'turn', axis: f.axis, pts: thin([...f.pts, f.pts[0]], tol).slice(0, -1), ...(f.oval.every(v => near(v, 1)) ? {} : { oval: f.oval }) } : { ...f, path: thin(f.path, tol) }; }
  if (p.elec) { q.elec = { kind: p.elec.kind, ...(p.elec.mah ? { mah: p.elec.mah } : {}) }; } else if (p.shape !== 'pcb') { q.resin = p.resin; q.process = p.process; if (p.finish !== 'none') q.finish = p.finish; if (p.draft) q.draft = p.draft; if (p.undercuts) q.undercuts = p.undercuts; if (p.cost) q.cost = p.cost; }
  if (p.colour !== RESINS[p.resin]?.col) q.colour = p.colour; if (p.qty > 1) q.qty = p.qty; if (p.spots) q.spots = p.spots; q.fix = p.fix; if (p.fixQty) q.fixQty = p.fixQty; q.order = p.order;
  for (const k of ['parent', 'through', 'bosses', 'holes']) if (p[k]?.length) q[k] = p[k]; if (p.lip) q.lip = { into: p.lip.into };
  if (p.marks) q.marks = p.marks.map(m => { const o = { ...m }; if (o.how === 'print') delete o.how; return o; });
  q.dir = p.dir; q.lvl = p.lvl; return q;
}
export function exampleFor(concept = {}) {
  const g = guessArch({ name: concept.name, category: concept.category, spec: { description: [concept.description, concept.read].filter(Boolean).join(' ') } }), arch = ['custom', 'puck', 'case'].includes(g) || !ARCHES[g] ? (concept.category === 'electronics' ? 'headphones' : g === 'custom' ? 'tumbler' : g) : g;
  const s = archetype(arch, {}); return { arch, text: `For the level of detail, this is ${ARCHES[arch].label} from our library as it is engineered. Learn how thoroughly a product is laid out, how parts are held and how curves are written. Do not copy its design, sizes or colours: the client's product is the one in their picture.\n${s.parts.map(p => JSON.stringify(plainPart(p))).join('\n')}` };
}

// ---- answers into parts ----
// a part as it was written → one the engine takes: corners of a turned outline rounded, electronic parts as bought in, a curve on a solid
export function partOf(q) {
  if (!q || typeof q !== 'object') return null; const p = { ...q };
  if (p.elec && ELEC[p.elec.kind]) { p.resin = 'bought in'; p.process = 'bought in'; p.size ||= ELEC[p.elec.kind].size; p.cost = priceOf(p); }
  if (p.form && typeof p.form === 'object') { const f = { ...p.form }; if (f.kind === 'turn' && Array.isArray(f.pts) && f.pts.some(x => Number(x?.[2]) > 0)) f.pts = rounded(f.pts.map(x => [Number(x?.[0]) || 0, Number(x?.[1]) || 0, Number(x?.[2]) || 0])); p.form = f; if (!['box', 'cyl'].includes(p.shape)) p.shape = f.kind === 'turn' ? 'cyl' : 'box'; p.size ||= [20, 20, 20]; }
  return p;
}
// a lip needs what it goes into, an opening needs the part: cleanAssembly drops what points at nothing
const specOf = (res, name) => pullOrder(cleanAssembly({ arch: 'custom', v: 2, kind: res.kind === 'electronics' ? 'electronics' : 'goods', age: res.age, name, parts: (res.parts || []).map(partOf).filter(Boolean) }));
// pulled apart, what sits above stays above: a part drawn downward past one that is under it (the lower grille of a microphone, through its
// base) is lifted clear of it, with what is on it. Only how far it comes away changes, never which way it faces.
export function pullOrder(s) {
  const up = p => Math.abs(p.dir[2]) > .9, off = p => p.dir[2] * p.lvl, skip = p => /screw|bolt|insert/i.test(p.name) || p.spots?.length, lo = p => p.at[2] - p.size[2] / 2, hi = p => p.at[2] + p.size[2] / 2;
  const over = (a, b) => [0, 1].every(k => Math.abs(a.at[k] - b.at[k]) < (a.size[k] + b.size[k]) / 2 - .5), boards = new Set(s.parts.filter(p => p.shape === 'pcb').map(p => p.id));
  const own = s.parts.filter(p => up(p) && !skip(p) && !boards.has(p.parent)).sort((a, b) => lo(a) - lo(b) || hi(a) - hi(b)), lift = (p, d) => { p.lvl = Math.round((p.lvl + d * Math.sign(p.dir[2])) * 10) / 10; };
  own.forEach((p, i) => { let least = -Infinity; for (const q of own.slice(0, i)) if (over(p, q)) { if (hi(q) <= lo(p) + 1) least = Math.max(least, off(q) + .3); else if (q.shape === 'cup' && q.open === '+' && q.axis === 'z' && hi(p) <= hi(q) + p.size[2]) least = Math.max(least, off(q) + .3); }
    const d = least - off(p); if (d < .05) return; lift(p, d); for (const c of s.parts) if (c !== p && c.parent === p.id && up(c) && (skip(c) || p.shape === 'pcb')) lift(c, d); });
  return s;
}
// changes laid over what there is: a known id takes the fields given, a new one is a new part, `drop` goes
export function applyChanges(raw, ch) {
  const drop = new Set((Array.isArray(ch.drop) ? ch.drop : []).map(String)), by = new Map(raw.filter(p => !drop.has(p.id)).map(p => [p.id, p]));
  for (const q of Array.isArray(ch.parts) ? ch.parts : []) { if (!q || typeof q !== 'object' || !q.id || drop.has(String(q.id))) continue; const old = by.get(q.id); if (!old && !(q.shape || q.form || q.elec)) continue; const m = { ...old, ...q }; for (const [k, v] of Object.entries(m)) if (v === null) delete m[k]; if (old?.elec && q.elec) m.elec = { ...old.elec, ...q.elec }; by.set(q.id, m); }
  return [...by.values()];
}
// the parts written out so far in an answer that is still arriving: every whole object in its "parts" list
export function partsSoFar(text) {
  const at = text.search(/"parts"\s*:\s*\[/); if (at < 0) return []; const out = []; let i = text.indexOf('[', at) + 1, from = -1, deep = 0, str = false;
  for (; i < text.length; i++) { const c = text[i]; if (str) { if (c === '\\') i++; else if (c === '"') str = false; continue; } if (c === '"') { str = true; continue; } if (c === '{') { if (!deep++) from = i; } else if (c === '}') { if (!--deep) { try { out.push(JSON.parse(text.slice(from, i + 1))); } catch { /* not a whole part */ } } } else if (c === ']' && !deep) break; }
  return out;
}
export function readAnswer(text) {
  const t = String(text || ''), a = t.indexOf('{'), z = t.lastIndexOf('}'); if (a < 0) throw new Error('the answer had no layout in it');
  try { return JSON.parse(t.slice(a, z + 1)); } catch (e) { // one part written badly does not lose the rest
    const parts = partsSoFar(t); if (parts.length < 3) throw new Error(`the answer could not be read (${String(e.message).slice(0, 90)})`);
    const word = k => { const m = new RegExp(`"${k}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*"|-?\\d+(?:\\.\\d+)?|true|false)`).exec(t); try { return m ? JSON.parse(m[1]) : undefined; } catch { return undefined; } };
    return { product: word('product'), kind: word('kind'), age: word('age'), read: word('read'), why: word('why'), match: word('match'), look: word('look'), parts, partial: true }; }
}
// what an answer costs, in cents: Opus at $4 a million tokens in, $20 out, $5 to keep the instructions and 20 cents to read them back
export const usageCents = u => ((u.input_tokens || 0) * 4 + (u.output_tokens || 0) * 20 + (u.cache_creation_input_tokens || 0) * 5 + (u.cache_read_input_tokens || 0) * .2) / 1e4;
// streamed, so a long layout is not cut short and the page can follow it
export function askStreaming({ client = null, model = process.env.ENGINEERING_MODEL || CHECK_MODEL(), maxTokens = 64000, effort = 'medium', onUsage = () => {} } = {}) {
  const c = client || new Anthropic();
  return async (system, content, { onText = () => {} } = {}) => {
    const stream = c.beta.messages.stream({ model, max_tokens: maxTokens, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', output_config: { effort }, system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }], messages: [{ role: 'user', content }] });
    let sofar = ''; stream.on('text', d => { sofar += d; onText(sofar); });
    const msg = await stream.finalMessage(); onUsage(msg.usage || {}); if (msg.stop_reason === 'refusal') throw new Error('Claude declined this one');
    const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join(''); if (msg.stop_reason === 'max_tokens' && partsSoFar(text).length < 3) throw new Error('the answer ran out of room');
    return readAnswer(text);
  };
}

// ---- what it is shown: the product from its parts, all round, and pulled apart ----
const EYE = { front: [0, -1, 0], side: [1, 0, 0], top: [0, 0, 1], corner: [.62, -1, .62], back: [-.62, 1, .62], under: [.5, -1, -.8] };
export async function composeViews(spec) {
  const e = extentOf(spec.parts).size, flat = e[2] < Math.min(e[0], e[1]) * .6, S = 520, views = [['corner', EYE.corner, 0], [flat ? 'top' : 'front', flat ? EYE.top : EYE.front, 0], [flat ? 'front' : 'side', flat ? EYE.front : EYE.side, 0], ['pulled apart', EYE.corner, 1], ['back', EYE.back, 0], ['underneath', EYE.under, 0]];
  const solid = spec.parts.some(p => RESINS[p.resin].clear) ? { ...spec, parts: spec.parts.filter(p => !RESINS[p.resin].clear) } : spec; // clear parts are seen through
  const shots = []; for (const [, view, t] of views) { const p = await isoPicture(t || !solid.parts.length ? spec : solid, { t, view, fit: [250, 250], cables: false }); shots.push(p && await sharp(Buffer.from(p.href.split(',')[1], 'base64')).flatten({ background: '#ffffff' }).resize({ width: S, height: S, fit: 'contain', background: '#ffffff' }).toBuffer()); }
  const buf = await sharp({ create: { width: S * 3 + 40, height: S * 2 + 30, channels: 3, background: '#ffffff' } }).composite(shots.map((input, i) => input && { input, left: 10 + (i % 3) * (S + 10), top: 10 + Math.floor(i / 3) * (S + 10) }).filter(Boolean)).jpeg({ quality: 84 }).toBuffer();
  return { buf, words: `top row: three quarters from the front right, the ${views[1][0]}, the ${views[2][0]}; bottom row: pulled apart, from behind, from underneath` };
}
const imageBlock = buf => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: buf.toString('base64') } });
const bads = E => E.checks.filter(c => c.level === 'bad'), warns = E => E.checks.filter(c => c.level === 'warn' && /touch(es)? nothing|clear inside|no screw|hold/i.test(c.text));

export async function composeAssembly({ concept = {}, photo = null, ask, rounds = 4, onStep = () => {}, until = Infinity, views = composeViews, from = null, change = '' } = {}) {
  const words = [concept.name && `"${String(concept.name).slice(0, 80)}"`, concept.category && `category ${concept.category}`, concept.description && String(concept.description).slice(0, 1200), concept.twist && `what is ours: ${String(concept.twist).slice(0, 300)}`, concept.size && `size: ${concept.size}`, concept.notes && `the client adds: ${String(concept.notes).slice(0, 600)}`].filter(Boolean).join('; ');
  const pic = photo ? await sharp(photo).flatten({ background: '#ffffff' }).resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 86 }).toBuffer() : null;
  const intro = [{ type: 'text', text: exampleFor(concept).text }, ...(pic ? [{ type: 'text', text: 'The client\'s picture:' }, imageBlock(pic)] : []), { type: 'text', text: `The client's words: ${words || 'none given'}.${pic ? '' : ' There is no picture: design it from the words.'}` }];
  // follow the answer as it is written: the product so far, a few parts at a time
  const follow = (n, base) => { let seen = 0, last = 0; return { onText: t => { if (Date.now() - last < 700) return; last = Date.now(); const got = partsSoFar(t); if (got.length === seen) return; seen = got.length; const raw = base ? applyChanges(base, { parts: got }) : got; let parts = null; try { parts = specOf({ parts: raw, kind: 'goods' }, concept.name).parts; } catch { parts = null; } onStep({ step: base ? 'refining' : 'parts', n, names: got.map(p => String(p.name || base?.find(q => q.id === p.id)?.name || p.id).slice(0, 60)), ...(parts ? { parts } : {}) }); } }; };
  onStep({ step: 'reading', n: 1 });
  const want = String(change || '').trim().slice(0, 1200), going = Boolean(from?.parts?.length && want);
  const res = going ? { product: true, kind: from.kind, age: from.age, parts: from.parts.map(plainPart) } : await ask(COMPOSE_SYSTEM, [...intro, { type: 'text', text: 'Engineer this product. Lay out its parts.' }], follow(1, null));
  if (!res || res.product === false || !res.parts?.length) return { status: 'not-a-product', why: String(res?.why || 'The concept is not a product made of parts').slice(0, 300) };
  let raw = res.parts.map((p, i) => ({ ...p, id: String(p?.id || `p${i + 1}`) })), spec = specOf({ ...res, parts: raw }, concept.name), E = engineer(spec), best = null; const log = [];
  const rank = x => (x.match ?? 60) - Math.min(60, x.bad.length * 6), keep = x => { if (!best || rank(x) >= rank(best)) best = x; }; let was = null;
  let cur = { n: 1, raw, spec, E, bad: bads(E).map(c => c.text), match: null }; log.push({ n: 1, parts: spec.parts.length, bad: cur.bad });
  for (let n = 2; n <= rounds + 1 && Date.now() < until; n++) {
    onStep({ step: 'checking', n, parts: cur.spec.parts, bad: cur.bad.length });
    let sheet = null; try { sheet = await views(cur.spec); } catch { sheet = null; }
    const said = [...cur.bad.slice(0, 24).map(t => `- ${t}`), ...warns(cur.E).slice(0, 8).map(c => `- (smaller) ${c.text}`)];
    const asked = !going ? '' : n === 2 ? `The client has this product and asks for a change: "${want}". Make it, everywhere it reaches (what holds it, what it passes through, what it is wired to), and leave the rest as it is. ` : `The client asked for this change: "${want}". It should show now; put right what it broke. `;
    let ch; try { ch = await ask(COMPOSE_SYSTEM, [...intro, { type: 'text', text: `Your parts now:\n${cur.raw.map(p => JSON.stringify(p)).join('\n')}` }, ...(sheet ? [{ type: 'text', text: `The product drawn from those parts (${sheet.words}). Printing, symbols, sound openings and surface texture are not shown in this drawing; clear parts are left out of the assembled views, so what is behind them shows:` }, imageBlock(sheet.buf)] : []),
      { type: 'text', text: `${said.length ? `The engine found these problems:\n${said.join('\n')}` : 'The engine finds nothing wrong.'}\n\n${asked}${going ? 'match is how well the change is done.' : pic ? 'Compare it with the client\'s picture feature by feature: the outline and proportions, each curve and radius, how many of each thing and where, the colours.' : 'Compare it with the client\'s words, and with a finished product of its kind.'} Then give your changes: fix every problem${going ? '' : ', and bring it closer'}.` }], follow(n, cur.raw)); }
    catch (e) { if (n === 2 && going) throw e; if (n === 2 && !best) { keep(cur); } log.push({ n, failed: String(e.message).slice(0, 160) }); break; }
    const match = Number.isFinite(Number(ch?.match)) && ch?.match != null ? Math.max(0, Math.min(100, Math.round(Number(ch.match)))) : null; cur.match = match; log.at(-1).match = match; log.at(-1).look = String(ch?.look || '').slice(0, 400); if (!(going && n === 2)) keep(cur);
    const changed = (ch?.parts?.length || 0) + (ch?.drop?.length || 0); if (!(going && n === 2) && !cur.bad.length && (match ?? 100) >= MATCH) break; if (!changed) { if (!best) throw new Error('no change came back'); break; }
    if (!going && n > 3 && !cur.bad.length && match != null && was != null && match <= was) break; was = match ?? was; // clear, and no longer getting closer: another look would cost time and change little
    const nraw = applyChanges(cur.raw, ch), ns = specOf({ ...res, parts: nraw }, concept.name), nE = engineer(ns), bad = bads(nE).map(c => c.text);
    if (bad.length > cur.bad.length + 4 && best) { log.push({ n, parts: ns.parts.length, bad, refused: true }); break; } // a repair that makes it much worse is not taken
    cur = { n, raw: nraw, spec: ns, E: nE, bad, match: null }; log.push({ n, parts: ns.parts.length, bad }); onStep({ step: 'refining', n, parts: ns.parts, bad: bad.length, match });
  }
  // the last one has not been looked at: it was made from one that had, to be closer
  if (cur.match == null) { cur.match = best?.match != null ? Math.min(100, best.match + 2) : null; keep(cur); }
  return { status: best.bad.length ? 'needs-work' : 'clear', spec: best.spec, eng: best.E, rounds: log, match: best.match, read: String(res.read || '').slice(0, 900), why: String(res.why || '').slice(0, 400) };
}
