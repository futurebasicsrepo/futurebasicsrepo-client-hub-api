// A few words → a CAD flat, with no AI: "boxy black hoodie with a cargo pocket and a two-way zip" is matched to the bases we have drawings of,
// the add-ons and parts it names, and its colour, as picks the recipe cooks (src/lab-recipe.js cookRecipe). What was asked for and is not in
// the drawing is said, never dropped quietly. Used by the Create page (/lab/create, src/lab-create.html), served as /lab/lab-words.js.
import { allBases, addonsFor, toggleAddon, takesParts, baseSketch, drawnOn, COLOUR_SYSTEMS, MAX_PARTS } from './lab-recipe.js';
import { STYLES } from './lab-flats.js';
import { FLAT_PARTS } from './lab-flat-parts.js';

// one word for each thing people call by several names; the drawing's names are on the right
const SAME = { tshirt: 'tee', tees: 'tee', 't-shirt': 'tee', trousers: 'pants', trouser: 'pants', pant: 'pants', slacks: 'pants', denims: 'jeans', jean: 'jeans', jogger: 'joggers', sweatpant: 'sweatpants', short: 'shorts', legging: 'leggings', sweatshirt: 'sweatshirt', jumper: 'sweatshirt',
  pullover: 'sweatshirt', crewneck: 'sweatshirt', trainers: 'sneaker', trainer: 'sneaker', sneakers: 'sneaker', shoes: 'shoe', boots: 'boot', sandals: 'sandal', rucksack: 'backpack', hoody: 'hoodie', hoodies: 'hoodie', zipper: 'zip', zips: 'zip', zippers: 'zip', coats: 'coat', parka: 'parka', gilet: 'vest', bodywarmer: 'vest',
  bags: 'bag', caps: 'cap', hats: 'hat', gray: 'grey', colored: 'coloured', sleeves: 'sleeve', pockets: 'pocket', buttons: 'button', snaps: 'snap', dresses: 'dress', skirts: 'skirt', jackets: 'jacket', shirts: 'shirt', polos: 'polo', tanks: 'tank', vests: 'vest', mugs: 'mug', socks: 'socks', buckles: 'buckle', straps: 'strap', popper: 'snap', poppers: 'snap', teddy: 'bear' };
const STOP = new Set('a an the with and in of for on to my our some that this please make draw design create me it is by at from style kind piece garment very really nice cool new'.split(' '));
// what the piece itself is: the last of these in the words before "with" names it. Each names the styles it can be (keys of STYLES), or a base's own word
const NOUNS = { tee: ['tee', 'longsleeve'], shirt: ['shirt', 'shirtss', 'tee'], longsleeve: ['longsleeve'], tank: ['tank'], polo: ['polo'], sweatshirt: ['crewneck', 'polo'], hoodie: ['hoodie', 'ziphoodie'], jacket: ['jacket', 'coat', 'vest'], coat: ['coat', 'jacket'], parka: ['coat', 'jacket'], vest: ['vest', 'tank'], bomber: ['jacket'], blazer: ['jacket', 'coat'],
  pants: ['pants'], jeans: ['pants'], chinos: ['pants'], joggers: ['pants'], sweatpants: ['pants'], shorts: ['shorts'], skirt: ['skirt'], leggings: ['leggings'], dress: ['dress'], fleece: ['crewneck', 'jacket', 'hoodie'], sweater: ['crewneck'], bodysuit: ['bodysuit'], bikini: ['bikini'], swimsuit: ['onepiece', 'swimsuit'], beanie: ['beanie'], cap: ['cap'], hat: ['cap', 'beanie'] };
// nouns that name a whole shelf of its own: any bag, any shoe
const KINDS = { bag: 'bag', sneaker: 'shoe', shoe: 'shoe', boot: 'shoe', runner: 'shoe', cleat: 'shoe' };
const CUT = { boxy: 'boxy', oversized: 'oversized', oversize: 'oversized', baggy: 'baggy', cropped: 'cropped', crop: 'cropped', wide: 'wide', slim: 'slim', relaxed: 'relaxed', flared: 'flared', flare: 'flared' };
const PLAIN = new Set(['straight', 'tapered', 'classic', 'regular', 'plain', 'basic']); // words for the ordinary one: said or not, it is a better answer than one with cargo pockets nobody asked for
const COLOURS = { black: '#141416', white: '#f7f6f2', 'off white': '#f2efe6', cream: '#efe6cf', ecru: '#e9e0c9', bone: '#efe8da', sand: '#d8c9a8', beige: '#d9c7a5', tan: '#b98d5f', khaki: '#a5946b', brown: '#5f4431', chocolate: '#43302b', grey: '#9b9ca0', charcoal: '#3a3a3e', navy: '#1f2a44', blue: '#2f56a6', cobalt: '#2448b8', 'light blue': '#a9c3dd', 'sky blue': '#9bb7d4',
  teal: '#1f6f73', green: '#2f6b46', 'forest green': '#23392c', olive: '#5b5f3a', sage: '#a3ae8d', mint: '#bfe3cf', yellow: '#e8c33b', mustard: '#c9962b', orange: '#d9702b', rust: '#a5502c', red: '#b9322b', burgundy: '#5e1f2c', maroon: '#5b2028', pink: '#e3a9b6', 'hot pink': '#d9407f', purple: '#5f4b8b', lilac: '#c8b6e2', lavender: '#c3b7dd', silver: '#b9bcc0', gold: '#b08d3f' };
for (const s of COLOUR_SYSTEMS) for (const c of s.colours) if (!COLOURS[c.name.toLowerCase()]) COLOURS[c.name.toLowerCase()] = c.hex;

// the colours the Create page offers, light to dark within each family
export const CREATE_COLOURS = ['White', 'Cream', 'Sand', 'Tan', 'Brown', 'Chocolate', 'Grey', 'Charcoal', 'Black', 'Light blue', 'Blue', 'Navy', 'Sage', 'Olive', 'Forest green', 'Mustard', 'Rust', 'Red', 'Burgundy', 'Pink', 'Lilac'].map(name => ({ name, hex: COLOURS[name.toLowerCase()] }));

const norm = s => String(s || '').toLowerCase().replace(/t[\s-]shirts?\b/g, 'tee').replace(/long[\s-]sleeved?\b/g, 'long-sleeve').replace(/short[\s-]sleeved?\b/g, 'short-sleeve').replace(/crew[\s-]neck/g, 'crewneck').replace(/press[\s-]stud/g, 'snap').replace(/\bzip[\s-]?up\b/g, 'zip').replace(/half[\s-]zip/g, 'half-zip').replace(/quarter[\s-]zip/g, 'quarter-zip').replace(/two[\s-]way/g, 'two-way').replace(/[^a-z0-9\s-]/g, ' ');
const tok = s => norm(s).split(/[\s/]+/).map(w => SAME[w] || w).filter(w => w && !STOP.has(w));
const loose = w => w.flatMap(x => (x.includes('-') ? [x, ...x.split('-').map(y => SAME[y] || y)] : [x]));

let INDEX = null;
function index() {
  if (INDEX) return INDEX;
  const bases = allBases().map(b => ({ b, words: new Set(loose(tok(`${b.label} ${STYLES[b.style]?.label || ''} ${b.shelf || ''} ${b.kind === 'shoe' ? 'shoe ' + b.note : ''}`))), own: new Set(loose(tok(b.label))) })), n = new Map();
  for (const { words } of bases) for (const w of words) n.set(w, (n.get(w) || 0) + 1);
  return (INDEX = { bases, idf: w => Math.log((bases.length + 1) / ((n.get(w) || 0) + .5)), known: w => n.has(w) });
}
// the colour named, longest name first ("forest green" before "green")
function colourIn(text) { const t = ` ${norm(text)} `, hit = Object.keys(COLOURS).sort((a, b) => b.length - a.length).find(k => t.includes(` ${k.replace('gray', 'grey')} `)); return hit ? { name: hit.replace(/^./, c => c.toUpperCase()), hex: COLOURS[hit] } : null; }

// how well the bases match what the piece is said to be → [{ base, score }], best first; [] when no word names anything we have a drawing of
export function matchBases(head, limit = 4) {
  const { bases, idf, known } = index(), ws = loose(tok(head)).filter(w => !COLOURS[w]), hits = ws.filter(known); if (!hits.length) return [];
  const noun = [...ws].reverse().find(w => NOUNS[w] || KINDS[w] || bases.some(x => x.own.has(w) && [...x.own].pop() === w));
  const styles = NOUNS[noun], fits = x => !noun || (styles ? styles.includes(x.b.style) || (x.own.has(noun) && noun !== 'cap') : KINDS[noun] ? x.b.kind === KINDS[noun] || (noun === 'bag' && (x.b.style === 'tote' || x.own.has('bag'))) : x.own.has(noun)), cut = ws.map(w => CUT[w]).filter(Boolean);
  const l = bases.filter(fits).map(x => { let s = 0; for (const w of new Set(hits)) { const k = CUT[w] ? .4 : 1; if (x.own.has(w)) s += idf(w) * k; else if (x.words.has(w)) s += idf(w) * .5 * k; } // how it is cut says less than what it is: a cropped puffer is a puffer first
    if (styles) s += x.b.style === styles[0] ? .6 : 0; if (noun && x.own.has(noun)) s += 1.5; if (!x.b.shelf) s += .9; if (/classic|pullover|plain/i.test(x.b.label)) s += .3;
    s -= [...x.own].filter(w => !ws.includes(w) && w !== noun).reduce((n, w) => n + (CUT[w] || PLAIN.has(w) ? .3 : .45), 0); if (cut.length && cut.some(c => x.own.has(c))) s += 1.2;
    return { base: x.b, score: +s.toFixed(3) }; }).sort((a, b) => b.score - a.score);
  // a staple and the sketch it is drawn on are one drawing: the first of them stands for both
  const seen = new Set(), out = []; for (const r of l) { if (out.length && (r.score <= 0 || r.score < out[0].score * .5)) break; // far worse than the best: not an answer to what was asked
    const k = (r.base.style && (r.base.sketch || baseSketch(r.base))) || r.base.id; if (seen.has(k) || seen.has(r.base.label)) continue; seen.add(k); seen.add(r.base.label); out.push(r); if (out.length >= limit) break; }
  return out.length && out[0].score > 0 ? out : [];
}
// a product that is engineered as parts, not cut from a pattern, by the thing it is called: 'electronics', 'home' or 'toys'; '' for clothes, bags,
// shoes and soft toys, and for words that name nothing here. The last thing named is what it is: a speaker tee is a tee, a phone pouch a pouch.
const MADE = {
  electronics: 'microphone mic speaker soundbar headphone headset earphone earbud synth synthesizer synthesiser sampler sequencer groovebox pedal keyboard controller gamepad joystick remote charger dock powerbank lamp torch flashlight lantern clock radio camera webcam projector turntable player amplifier amp console handheld gadget device tracker sensor robot drone phone smartphone tablet monitor router thermostat doorbell vacuum fan heater humidifier purifier diffuser kettle blender toaster hairdryer dryer shaver trimmer toothbrush smartwatch wearable printer scanner scooter ebike instrument metronome tuner walkman boombox intercom alarm hub light'.split(' '),
  home: 'candle holder candlestick vase planter tray organiser organizer stand hanger hook lunchbox grinder jar canister dispenser pitcher carafe teapot corkscrew opener cutlery stapler ruler razor comb hairbrush tool knife scissors wrench hammer toolbox crate stool chair shelf mirror doorstop bookend coaster ashtray lighter flask thermos cooler case box'.split(' '),
  toys: 'toy figure figurine collectible statue puzzle car truck train blocks yoyo dice chess game kite boardgame'.split(' ')
};
const MADE_OF = new Map(Object.entries(MADE).flatMap(([k, l]) => l.map(w => [w, k])));
export function whatItIs(text) {
  const t = String(text || '').toLowerCase().replace(/power bank/g, 'powerbank').replace(/hair dryer/g, 'hairdryer'); if (/\b(vinyl|action|collectible) (figure|figurine|toy)/.test(t)) return 'toys';
  const { bases } = index(), stops = w => NOUNS[w] || KINDS[w] || /^(strap|sleeve|cover|patch|pin|lanyard|sticker|print|graphic|logo|fabric|cloth)$/.test(w) || bases.some(x => x.b.kind !== 'object' && [...x.own].pop() === w), one = w => MADE_OF.get(w) || MADE_OF.get(w.replace(/s$/, ''));
  for (const part of [t.split(/\b(?:with|in|that|which|for|made|on|of|from|to)\b|[,.;:(]/)[0], t]) for (const w of part.split(/[^a-z0-9]+/).filter(Boolean).reverse()) { const k = one(w); if (k) return k; if (stops(w) || stops(w.replace(/s$/, ''))) return ''; }
  return '';
}
// one thing asked for ("a cargo pocket", "two-way zip") → the add-on or the part that is it, for this base
const ZIPPED = /zip/i;
function detailFor(phrase, base) {
  const ws = loose(tok(phrase)).filter(w => !COLOURS[w]); if (!ws.length) return null;
  const score = label => { const l = new Set(loose(tok(label))), hit = ws.filter(w => l.has(w)).length; return hit ? hit / Math.max(ws.length, 1) + hit / Math.max(l.size, 1) * .5 : 0; };
  const add = addonsFor(base).map(a => ({ addon: a, s: score(a.label) })).filter(x => x.s >= 1).sort((a, b) => b.s - a.s)[0];
  const part = takesParts(base) ? FLAT_PARTS.map(p => ({ part: p, s: Math.max(score(p.label), score(`${p.label} ${p.words}`) * .9) - (p.id.startsWith('own-') ? 0 : .02) })).filter(x => x.s >= .95 && !(x.part.kind === 'zips' && x.part.sew && ZIPPED.test(base.label))).sort((a, b) => b.s - a.s)[0] : null;
  return add && (!part || add.s >= part.s - .15) ? add : part || null;
}
// the whole request → { colour, options: [{ base, addons, parts, score }], missed: [words not drawn] }.
// `picks`: what was chosen from the library instead of typed (a base id, part ids), which always wins over the words
export function cadFromWords(text, picks = {}, { limit = 3 } = {}) {
  const raw = String(text || '').trim().slice(0, 600), colour = picks.colour || colourIn(raw), at = raw.search(/\b(with|featuring|has|plus)\b/i), head = at > 0 ? raw.slice(0, at) : raw.split(/[,.;\n]/)[0], tail = at > 0 ? raw.slice(at) : raw.slice(head.length);
  const asked = tail.replace(/\b(with|featuring|has|plus)\b/gi, ',').split(/,|;|\.|\n|\band\b|&|\+/i).map(s => s.trim()).filter(s => tok(s).length);
  const chosen = picks.base ? allBases().find(b => b.id === picks.base) : null, bases = chosen ? [{ base: chosen, score: 99 }] : matchBases(head, limit).length ? matchBases(head, limit) : matchBases(raw, limit);
  const missedIn = [], options = bases.map(({ base, score }) => { let addons = [], missed = []; const parts = (picks.parts || []).filter(() => takesParts(base)).slice(0, MAX_PARTS), drawn = drawnOn(base);
    const heads = chosen || !base.style ? [] : tok(head).filter(w => CUT[w] === 'cropped').map(() => 'cropped');
    for (const q of [...heads, ...asked]) { const own = new Set(loose(tok(base.label))); if (loose(tok(q)).filter(w => !COLOURS[w]).every(w => own.has(w))) continue; // the drawing is already that
      const d = base.style ? detailFor(q, base) : null; if (!d) { if (tok(q).some(w => !COLOURS[w])) missed.push(q.replace(/^(a|an|the)\s+/i, '')); continue; }
      if (d.addon) { if (!drawn.includes(d.addon.id) && !addons.includes(d.addon.id)) addons = toggleAddon(addons, d.addon.id, base); } else if (!parts.includes(d.part.id) && parts.length < MAX_PARTS) parts.push(d.part.id); }
    missedIn.push(missed); return { base: base.id, addons, parts, score, missed }; });
  return { colour, options, missed: missedIn[0] || [] };
}
