// every shot of the film. cam(X) → { p: where, l: at what, fov (wide), tall (upright), focus, lens, hand, roll, near }
const f = fn => fn.toString(), FAR = [[-60, 0], [-63, 3], [-66, -2], [-69, 2], [-72, 0]], AHEAD = [[1.5, -2.6], [2.9, 2.6], [4.4, -1.4], [6, 2.4], [8, -2]];
const KEEP = 'x: -(me.bal * 2.4 + me.balV * 0.9)', RAIL = `(me, u) => me.mode === 'grind' ? { ${KEEP} } : { y: 1, grind: u > 6 }`;
export const SETS = {
  phl: { city: 'philadelphia', sky: 'golden', car: 'formula', shots: [
    { id: 'wheel', i: 430, v: 0.01, n: 48, pre: 8, pack: FAR, hand: .12, cam: f(X => ({ p: X.at(X.lerp(2.75, 2.35, X.u), -2.1, .40), l: X.at(1.55, -.72, X.wide ? .38 : .44), fov: 30, tall: 40, lens: .5 })) },
    { id: 'helmet', i: 430, v: 0.01, n: 44, pre: 8, pack: FAR, hand: .12, cam: f(X => ({ p: X.at(X.lerp(2.9, 2.5, X.u), X.lerp(-1.5, -1.2, X.u), .98), l: X.at(-.1, 0, .86), fov: 24, tall: 30, lens: .5 })) },
    { id: 'launch', centre: .4, i: 430, v: 34, n: 30, pre: 11, pack: [[-1.0, 3.1], [-1.6, -3.1], [-3, .4], [-4, 3], [-4.6, -3]], hand: .9, cam: f(X => ({ p: X.road(436.6, -1.7, .24), l: X.u < .8 ? X.at(1, 0, .6) : X.road(430, 0, .7), fov: 30, tall: 44, lens: .12, quick: 2 })) },
    { id: 'museum', i: 192, v: 56, n: 36, pre: 6, pack: AHEAD, hand: .5, cam: f(X => ({ p: X.at(X.lerp(-10, -6.2, X.u), X.lerp(2.4, .7, X.u), X.lerp(3.0, .8, X.ease(X.u))), l: X.at(14, 0, 1.2), fov: 44, tall: 56, lens: .06 })) } ] },
  lv: { city: 'las-vegas', sky: 'dusk', car: 'formula', shots: [
    { id: 'lvwide', near: 'Fountains', v: 0.01, n: 60, pack: FAR, hand: .1, cam: f(X => ({ p: X.mark('Fountains', X.lerp(-40, 30, X.u), X.lerp(120, 96, X.u), X.lerp(9, 20, X.u)), l: X.mark('Fountains', 0, -10, 26), fov: 52, tall: 72, lens: 0 })) },
    { id: 'lvside', i: 612, v: 66, n: 34, pack: [[.1, -2.9], [1.6, 2.8], [2.8, -2.4], [-1.6, 2.6], [-2.6, -2]], hand: .8, cam: f(X => ({ p: X.at(X.lerp(-3.2, 2.6, X.ease(X.u)), 4.6, .5), l: X.at(X.lerp(.6, .2, X.u), -.6, .55), fov: 46, tall: 58, lens: .1 })) },
    { id: 'cockpit', i: 590, v: 60, n: 30, pack: AHEAD, view: 'cockpit', cam: f(X => null) },
    { id: 'crash', i: 602, lane: -5, turn: .72, v: 60, n: 19, pre: 2, slow: [[0, 1], [5, 1], [6, .4]], dim: true, steer: false, centre: 0, pack: [[-6, -2], [-8, 1.5], [-10, 0], [-12, 2], [-14, -2]], hand: 1, cam: f(X => ({ p: X.road(605.25, 11.2, .5), l: X.wide ? X.road(604.3, X.lerp(10.6, 11.4, X.u), .75) : X.road(604.35, X.lerp(11.5, 12.0, X.u), .85), fov: 27, tall: 44, lens: .05, quick: 2 })) } ] },
  tk: { city: 'tokyo', sky: 'storm', car: 'tokyo', shots: [
    { id: 'tkwide', near: 'Wako', v: 0.01, n: 56, pack: FAR, hand: .12, cam: f(X => ({ p: X.mark('Wako', X.lerp(-37, -31, X.u), X.lerp(28, 23, X.u), X.lerp(1.4, 3.4, X.u)), l: X.mark('Wako', 0, 0, 14), fov: 52, tall: 70, lens: .05 })) },
    { id: 'tkrain', i: 172, v: 60, n: 30, pack: AHEAD, hand: .7, cam: f(X => ({ p: X.at(X.lerp(-6.2, -4.8, X.u), X.lerp(-1.8, 1.4, X.ease(X.u)), .5), l: X.at(9, 0, 1.0), fov: 48, tall: 62, lens: .1, drops: .25 })) },
    { id: 'tkface', i: 60, v: 56, n: 30, pack: [[-1.6, -3], [-3, 3], [-5, -2], [-7, 2], [-9, 0]], hand: .7, cam: f(X => ({ p: X.at(X.lerp(7.6, 5.0, X.u), X.lerp(-2.4, -1.2, X.u), .42), l: X.at(0, .2, .62), fov: 40, tall: 52, lens: .16, drops: .15 })) } ] },
  tkf: { city: 'tokyo', sky: 'storm', car: 'formula', shots: [
    { id: 'nwheel', centre: 0, i: 60, v: 0.01, n: 46, pre: 10, pack: FAR, hand: .1, cam: f(X => ({ p: X.at(X.lerp(3.0, 2.5, X.u), -2.2, .42), l: X.at(1.55, -.72, X.wide ? .38 : .46), fov: 28, tall: 40, lens: .5 })) },
    { id: 'nhelmet', centre: 0, i: 60, v: 0.01, n: 46, pre: 10, pack: FAR, hand: .1, cam: f(X => ({ p: X.at(X.lerp(2.35, 2.0, X.u), X.lerp(-.75, -.5, X.u), X.lerp(1.74, 1.62, X.u)), l: X.at(-.05, -.02, .86), fov: 17, tall: 23, lens: .5 })) },
    { id: 'nwing', centre: .35, i: 60, v: 0.01, n: 30, pre: 10, pack: FAR, hand: .1, cam: f(X => ({ p: X.at(X.lerp(-4.6, -4.2, X.u), X.lerp(1.3, .5, X.u), .5), l: X.at(-1.6, 0, .55), fov: 30, tall: 42, lens: .4 })) },
    { id: 'npack', i: 172, v: 60, n: 30, pack: AHEAD, hand: .8, cam: f(X => ({ p: X.at(X.lerp(-5.6, -4.4, X.u), X.lerp(1.7, -1.0, X.ease(X.u)), .42), l: X.at(9, 0, .9), fov: 48, tall: 60, lens: .1, drops: .3 })) } ] },
  sf: { city: 'san-francisco', sky: 'golden', car: 'blacktop', shots: [
    { id: 'sfwide', near: 'Ferry Building', v: 0.01, n: 44, pack: FAR, hand: .1, cam: f(X => ({ p: X.mark('Ferry Building', X.lerp(-150, -110, X.u), X.lerp(-70, -40, X.u), X.lerp(34, 48, X.u)), l: X.wide ? X.mark('Ferry Building', 60, 20, 24) : X.mark('Ferry Building', 30, 0, 52), fov: 48, tall: 66, lens: 0 })) },
    { id: 'moto', i: 475, v: 58, n: 30, pack: AHEAD, hand: .8, cam: f(X => ({ p: X.at(X.lerp(4.6, 3.3, X.u), X.lerp(-2.6, -1.5, X.u), .5), l: X.at(-.1, 0, .85), fov: 42, tall: 52, lens: .16 })) } ] },
  hk: { city: 'hong-kong', sky: 'dusk', car: 'spigolo', shots: [
    { id: 'hkwide', near: 'Star Ferry', v: 0.01, n: 44, pack: FAR, hand: .1, cam: f(X => { const a = X.mark('Star Ferry', 0, 0, 0), k = X.mark('Kowloon skyline', 0, 0, 0), g = X.lerp(.34, .26, X.u), t = X.mark('Two IFC', 0, 0, 120); return { p: [a[0] + (k[0] - a[0]) * g, a[1] + (k[1] - a[1]) * g, X.lerp(26, 40, X.ease(X.u))], l: [t[0], t[1], X.wide ? 150 : 200], fov: 34, tall: 52, lens: 0 }; }) },
    { id: 'hkslash', i: 288, v: 62, n: 30, pack: [[-1.4, 2.8], [1.8, -2.8], [3.4, 2.4], [-3.4, -2], [5, 0]], hand: .8, cam: f(X => ({ p: X.at(X.lerp(6.6, 4.6, X.u), X.lerp(3.2, 1.4, X.u), .46), l: X.at(-.2, 0, .55), fov: 42, tall: 54, lens: .14 })) } ] },
  par: { city: 'paris', sky: 'golden', car: 'volata', shots: [
    { id: 'pawide', near: 'Trocad', v: 0.01, n: 72, pack: FAR, hand: .08, cam: f(X => ({ p: X.mark('Trocad', X.lerp(-20, 10, X.u), X.lerp(-60, -95, X.u), X.lerp(3, 24, X.ease(X.u))), l: X.mark('Eiffel', 0, 0, 120), fov: 44, tall: 62, lens: 0 })) },
    { id: 'parace', centre: .3, i: 522, v: 60, n: 30, pack: AHEAD, hand: .7, cam: f(X => ({ p: X.at(X.lerp(-7.4, -5.4, X.u), X.lerp(2.6, -1.4, X.ease(X.u)), .6), l: X.at(20, 0, 9), fov: 50, tall: 64, lens: .05 })) } ] },
  ldn: { city: 'london', sky: 'overcast', car: 'ironbridge', shots: [
    { id: 'ldnwide', near: 'Palace of', v: 0.01, n: 44, pack: FAR, hand: .1, cam: f(X => ({ p: X.mark('Palace of', X.lerp(-200, -180, X.u), X.lerp(160, 120, X.u), X.lerp(8, 16, X.u)), l: X.wide ? X.mark('Palace of', 0, 0, 34) : X.mark('Big Ben', 0, 0, 52), fov: 46, tall: 64, lens: 0 })) },
    { id: 'ldnrace', i: 404, v: 62, n: 30, pack: [[-1.2, -2.8], [-2, 2.8], [-3.4, 0], [-5, 2], [-7, -2]], hand: .8, cam: f(X => ({ p: X.at(X.lerp(8, 5.4, X.u), X.lerp(-2.8, -1.6, X.u), .5), l: X.at(-1, 0, .8), fov: 42, tall: 54, lens: .12 })) } ] },
  sksf: { city: 'skate-san-francisco', sky: 'golden', shots: [
    { id: 'crest', centre: .3, put: [330, -3.4, 0, 2.2], hands: '() => ({ y: 0 })', n: 66, pre: 10, hand: .15, cam: f(X => ({ p: X.at(X.lerp(-2.1, -4.6, X.ease(X.u)), X.lerp(-.7, -1.2, X.u), X.lerp(.35, 1.9, X.ease(X.u))), l: X.at(X.lerp(.3, 9, X.ease(X.u)), 0, X.lerp(.25, .7, X.ease(X.u))), fov: 40, tall: 54, lens: .22 })) },
    { id: 'bomb', put: [470, -3.4, 0, 15], hands: '() => ({ y: 1 })', n: 32, pre: 10, hand: .9, cam: f(X => ({ p: X.at(X.lerp(4.4, 3.2, X.u), X.lerp(1.6, .6, X.u), .5), l: X.at(-.4, 0, 1.05), fov: 44, tall: 54, lens: .14 })) },
    { id: 'flip', put: [470, -3.4, 0, 13], hands: '(me, u) => ({ y: 1, x: 0, flip: u > 7 && u < 7.8, pick: [1, 1] })', pre: 13, n: 42, slow: .34, hand: .3, cam: f(X => ({ p: X.at(X.lerp(-2.4, 1.6, X.ease(X.u)), -2.9, .5), l: X.at(.1, 0, 1.05), fov: 40, tall: 52, lens: .16 })) } ] },
  skph: { city: 'skate', sky: 'golden', shots: [
    { id: 'rail', put: [236.5, -21, 0, 11], hands: RAIL, pre: 20, n: 30, hand: .7, cam: f(X => ({ p: X.at(X.lerp(3.6, 2.4, X.u), X.lerp(-1.9, -1.4, X.u), .5), l: X.at(-.2, 0, 1.0), fov: 42, tall: 54, lens: .16 })) },
    { id: 'air', put: [964, -21, 0, 12], hands: '(me, u) => ({ y: 1, flip: u > 17.4 && u < 17.9 })', pre: 33, n: 66, slow: .2, hand: .12, cam: f(X => ({ p: X.at(X.lerp(3.4, 2.0, X.u), X.lerp(-3.0, -2.6, X.u), .1), l: X.at(.1, 0, 1.0), fov: 42, tall: 56, lens: .16 })) } ] },
};
