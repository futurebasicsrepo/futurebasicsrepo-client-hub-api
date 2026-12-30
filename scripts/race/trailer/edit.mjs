// the cut: [shot or card, seconds on screen, first frame used]
export const FPS = 24, CUT = [['card:presents', 2.5], ['pawide', 2.5, 6], ['ldnwide', 1.5, 2], ['hkwide', 1.5, 2], ['sfwide', 1.5, 2], ['black', .5], ['nwheel', 1.75, 2], ['nhelmet', 1.75, 2], ['crest', 2.5, 0], ['black', .5], ['nwing', 1, 4],
  ['launch', 1, 6], ['npack', 1, 3], ['hkslash', 1, 3], ['card:race', .5], ['lvside', 1, 7], ['cockpit', 1, 3], ['moto', 1, 3], ['card:skate', .5], ['bomb', 1, 4], ['rail', 1, 4], ['flip', 1.5, 3], ['parace', 1, 3], ['ldnrace', 1, 3], ['tkrain', 1, 3], ['museum', 1, 8], ['tkface', .5, 12], ['crash', .5, 4], ['air', 2.75, 0], ['black', .25], ['card:title', 3.5], ['card:end', 3.5]];
let t = 0; export const AT = CUT.map(([id, d, f = 0]) => { const a = t; t += d; return { id, d, f, t: +a.toFixed(3), n: Math.round(d * FPS) }; }); export const TOTAL = t;
if (process.argv[1].endsWith('edit.mjs')) console.log(JSON.stringify(AT.map(x => [x.id, x.t])), TOTAL);
