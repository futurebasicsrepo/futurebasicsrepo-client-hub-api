/* City Circuit: what grows and stands along the streets (docs/race.md, "The trees" and "On the pavement").
 *
 * A tree is a photograph of a real one. Two scanned trees (Poly Haven, CC0) were pictured from eight sides, with their colour shaded only by
 * their own leaves and with the way every leaf faces (real/tree-*.webp, made by scripts/race/trees.py). In the city each tree is one upright
 * card that turns to whoever looks at it and shows the two nearest of those pictures, blended; the sun lights it by the leaves' own
 * directions, so a crown is bright on one side and deep on the other, and it throws a shadow shaped like a tree. Two triangles each, where the
 * drawn crowns took seventy.
 *
 *   FBStreet.trees(T, scene, { base, sun, list, green }) → Promise (true when the pictures arrived)    list: [x, y, height, kind, seed, the ground's height there]
 */
(function () {
  'use strict';
  // where each tree stands in its picture: how much of the picture's height the tree fills
  const KINDS = [{ file: 'tree-street', fill: 0.9505 }, { file: 'tree-broad', fill: 0.9146 }];
  const CELL = [512, 410], COLS = 4, ROWS = 2, ASPECT = CELL[0] / CELL[1];
  const kept = {};
  const packed = (T, base, name) => (window.FBPictures ? kept[name] ||= window.FBPictures.colour(base + name + '.ktx2', { lasting: true }).then(t => { if (t) t.anisotropy = 4; else delete kept[name]; return t || picture(T, base + name + '.webp', true); }) : picture(T, base + name + '.webp', true));
  const picture = (T, url, colour) => kept[url] || (kept[url] = new Promise(done => new T.TextureLoader().load(url, t => { if (colour) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; done(t); }, undefined, () => { delete kept[url]; done(null); })));

  // The card, turned about its trunk to face `at` (the eye; for the shadow, the sun)
  const TURN = at => `
    vec3 fbC = iAt.xyz; vec2 fbF = normalize(${at}); vec3 fbR = vec3(-fbF.y, fbF.x, 0.0); vec3 transformed = fbC + fbR * position.x * iAt.w * ${ASPECT.toFixed(5)} + vec3(0.0, 0.0, position.y * iAt.w);
    float fbA = fract((atan(fbF.y, fbF.x) - iTurn.x) / 6.2831853 + 1.0) * 8.0, fbI = floor(fbA); vFbT = smoothstep(0.25, 0.75, fbA - fbI); float fbJ = mod(fbI + 1.0, 8.0);
    vec2 fbQ = vec2(position.x + 0.5, position.y); vUvA = vec2((mod(fbI, 4.0) + fbQ.x) / 4.0, 1.0 - (floor(fbI / 4.0) + 1.0 - fbQ.y) / 2.0); vUvB = vec2((mod(fbJ, 4.0) + fbQ.x) / 4.0, 1.0 - (floor(fbJ / 4.0) + 1.0 - fbQ.y) / 2.0); vFbLook = iTurn; vFbBall = vec3(fbF * 0.42, 0.0) + fbR * position.x * 1.5 + vec3(0.0, 0.0, position.y * 1.5 - 0.78);`;
  const IN = 'attribute vec4 iAt; attribute vec4 iTurn; varying vec2 vUvA, vUvB; flat varying float vFbT; flat varying vec4 vFbLook; varying vec3 vFbBall; uniform vec3 uSunW;\n', OUT = 'varying vec2 vUvA, vUvB; flat varying float vFbT; flat varying vec4 vFbLook; varying vec3 vFbBall; uniform sampler2D uTree, uLeaf; uniform vec3 uSunW, uGreen;\n';
  // the leaves thin out as a picture is made smaller; what is lost is given back, so a far tree is as full as a near one
  const LEAF = `vec4 fbT = mix(texture2D(uTree, vUvA), texture2D(uTree, vUvB), vFbT); { vec2 px = fwidth(vUvA) * vec2(2048.0, 820.0); fbT.a *= 1.0 + 0.28 * max(0.0, log2(max(px.x, px.y))); }`;

  function trees(T, scene, o) {
    const sets = KINDS.map((k, i) => o.list.filter(t => t[3] === i));
    return Promise.all(KINDS.map((k, i) => sets[i].length ? Promise.all([packed(T, o.base, k.file), picture(T, o.base + k.file + '-n.webp')]) : [1, 1])).then(pics => {
      if (pics.some(p => !p[0])) return false;
      sets.forEach((set, k) => { if (!set.length) return; const [tree, leaf] = pics[k], g = new T.InstancedBufferGeometry(), at = [], turn = [];
        g.setAttribute('position', new T.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setAttribute('normal', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
        for (const [x, y, h, , s, z = 0] of set) { at.push(x, y, z - 0.05, h / KINDS[k].fill); turn.push(s * 6.283, 0.82 + 0.36 * ((s * 7.3) % 1), (s * 13.7) % 1, 0); }
        g.setAttribute('iAt', new T.InstancedBufferAttribute(new Float32Array(at), 4)); g.setAttribute('iTurn', new T.InstancedBufferAttribute(new Float32Array(turn), 4)); g.instanceCount = set.length;
        const U = { uTree: { value: tree }, uLeaf: { value: leaf || tree }, uSunW: { value: o.sun }, uGreen: { value: o.green } };
        const mat = new T.MeshStandardMaterial({ roughness: 0.8, metalness: 0, envMapIntensity: 0.55, side: T.DoubleSide, alphaTest: 0.42, alphaToCoverage: true });
        mat.onBeforeCompile = sh => { Object.assign(sh.uniforms, U); sh.vertexShader = IN + sh.vertexShader.replace('#include <begin_vertex>', TURN('cameraPosition.xy - iAt.xy + vec2(1e-4)'))
            // a crown is not in its own card's shadow: it asks for the light a crown's depth nearer the sun
            .replace('#include <shadowmap_vertex>', '#if defined( USE_SHADOWMAP )\nvec4 fbKeep = worldPosition; worldPosition.xyz += uSunW * iAt.w * 0.62;\n#endif\n#include <shadowmap_vertex>\n#if defined( USE_SHADOWMAP )\nworldPosition = fbKeep;\n#endif');
          sh.fragmentShader = OUT + sh.fragmentShader.replace('#include <map_fragment>', LEAF + '\ndiffuseColor.a = fbT.a; { vec3 c = fbT.rgb; float leafy = smoothstep(-0.004, 0.012, c.g - max(c.r, c.b)); c *= mix(vec3(0.95), uGreen * vec3(1.0 + 0.22 * (vFbLook.z - 0.5), 1.0, 1.0 - 0.2 * (vFbLook.z - 0.5)), leafy) * vFbLook.y; diffuseColor.rgb = c; }')
            .replace('#include <normal_fragment_maps>', '{ vec3 nl = mix(texture2D(uLeaf, vUvA).rgb, texture2D(uLeaf, vUvB).rgb, vFbT) * 2.0 - 1.0; float ca = cos(vFbLook.x), sa = sin(vFbLook.x); nl = vec3(ca * nl.x - sa * nl.y, sa * nl.x + ca * nl.y, nl.z); vec3 nw = normalize(nl * 0.8 + normalize(vFbBall) * 0.9 + uSunW * 0.12 + vec3(0.0, 0.0, 0.10)); normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz); }'); };
        mat.customProgramCacheKey = () => 'tree';
        const m = new T.Mesh(g, mat); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.name = 'trees';
        const dm = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, alphaTest: 0.35, side: T.DoubleSide }); dm.onBeforeCompile = sh => { Object.assign(sh.uniforms, U); sh.vertexShader = IN + sh.vertexShader.replace('#include <begin_vertex>', TURN('uSunW.xy + vec2(1e-4)')); sh.fragmentShader = OUT + sh.fragmentShader.replace('#include <map_fragment>', LEAF + '\ndiffuseColor.a = fbT.a;'); }; dm.customProgramCacheKey = () => 'tree-shade'; m.customDepthMaterial = dm;
        scene.add(m); }); return true; });
  }

  // several shapes as one, so a thing made of parts is still one draw
  const join = (T, parts) => { const pos = [], nor = [], idx = []; for (const g of parts) { const k = pos.length / 3, p = g.attributes.position.array, n = g.attributes.normal.array; for (let i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); } const ix = g.index ? g.index.array : null; if (ix) for (const i of ix) idx.push(k + i); else for (let i = 0; i < p.length / 3; i++) idx.push(k + i); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g; };
  // The same shape in many places, dealt into blocks so what is out of sight is not drawn. o.reach: how far off it can still be made out; past
  // that a block is put away (city.js asks `near` as the car goes along).
  const many = (T, scene, geo, mat, at, o = {}) => { const by = new Map(), B = o.reach ? 90 : 260, out = [], d = new T.Object3D(); for (const p of at) { const k = Math.floor(p[0] / B) + ',' + Math.floor(p[1] / B); if (!by.has(k)) by.set(k, []); by.get(k).push(p); }
    for (const set of by.values()) { const m = new T.InstancedMesh(geo, mat, set.length); set.forEach(([x, y, z, a, k], i) => { d.position.set(x, y, z); d.rotation.set(0, 0, a); d.scale.setScalar(k || 1); d.updateMatrix(); m.setMatrixAt(i, d.matrix); }); m.castShadow = o.cast !== false; m.receiveShadow = true; if (o.order) m.renderOrder = o.order; m.computeBoundingSphere(); scene.add(m); out.push(m);
      if (o.reach) (scene.userData.fbNear = scene.userData.fbNear || []).push([m, m.boundingSphere.center.x, m.boundingSphere.center.y, (o.reach + m.boundingSphere.radius) ** 2]); } return out; };
  const near = (scene, x, y) => { for (const [m, mx, my, r] of scene.userData.fbNear || []) m.visible = (mx - x) ** 2 + (my - y) ** 2 < r; };

  // The road's own lamps: a tapering steel pole on a base, an arm that curves out over the kerb, and a flat head with its lens underneath.
  // list: [x, y, , , angle]; the arm reaches back along the angle, towards the road.
  function lamps(T, scene, list, o) {
    const pole = new T.LatheGeometry([[0.24, 0], [0.24, 0.10], [0.17, 0.16], [0.155, 0.9], [0.13, 0.98], [0.085, 6.9]].map(([r, z]) => new T.Vector2(r, z)), 10).rotateX(Math.PI / 2);
    const bend = new T.CatmullRomCurve3([[0, 0, 6.85], [-0.10, 0, 7.55], [-0.55, 0, 8.02], [-1.25, 0, 8.20], [-2.15, 0, 8.25]].map(p => new T.Vector3(...p))), arm = new T.TubeGeometry(bend, 14, 0.052, 6), head = new T.SphereGeometry(1, 14, 7, 0, 6.2832, 0, 1.5708).rotateX(Math.PI / 2).scale(0.46, 0.17, 0.12).translate(-2.45, 0, 8.18), under = new T.CircleGeometry(1, 14).rotateX(Math.PI).scale(0.46, 0.17, 1).translate(-2.45, 0, 8.18);
    const at = list.map(l => [l[0], l[1], 0, l[4]]); many(T, scene, join(T, [pole, arm, head, under]), new T.MeshStandardMaterial({ color: o.night ? 0x2c3136 : 0x4a4e52, roughness: 0.55, metalness: 0.6 }), at, { reach: o.reach });
    const lens = new T.CircleGeometry(1, 14).rotateX(Math.PI).scale(0.33, 0.12, 1).translate(-2.45, 0, 8.165); many(T, scene, lens, o.night ? new T.MeshBasicMaterial({ color: new T.Color(o.lit || 0xfff1c9).multiplyScalar(o.glow ? 7 : 1.2) }) : new T.MeshStandardMaterial({ color: 0xd8dcdf, roughness: 0.25 }), at, { cast: false, reach: o.reach });
    // seen from along the street the lens is edge-on, so at night the head also has a lit rim
    if (o.night) many(T, scene, new T.CylinderGeometry(1, 1, 0.05, 14, 1, true).rotateX(Math.PI / 2).scale(0.36, 0.14, 1).translate(-2.45, 0, 8.14), new T.MeshBasicMaterial({ color: new T.Color(o.lit || 0xfff1c9).multiplyScalar(o.glow ? 6 : 1) }), at, { cast: false });
  }

  // What stands on the pavements, from scans of real things (real/street.glb, Poly Haven, CC0): benches, planters, hydrants, lantern posts.
  // list: { bench: [[x, y, z, angle, size]], ... }. They arrive a moment later; the street is whole without them.
  let models = null;
  function props(T, scene, o) {
    models = models || import(o.assets + '/vendor/three/examples/jsm/loaders/GLTFLoader.js').then(m => (window.FBPictures ? window.FBPictures.model(new m.GLTFLoader(), o.base + 'street.glb', { lasting: true }) : null)).then(g => g || Promise.reject()).catch(() => { models = null; return null; });
    return models.then(g => { if (!g) return false; g.scene.updateMatrixWorld(true); const put = (name, at) => { const node = g.scene.getObjectByName(name); if (!node || !at || !at.length) return; node.traverse(x => { if (!x.isMesh) return; const geo = new T.BufferGeometry(); for (const n of ['position', 'normal', 'uv']) { const from = x.geometry.attributes[n]; if (!from) continue; const to = new Float32Array(from.count * from.itemSize); for (let i = 0; i < from.count; i++) for (let c = 0; c < from.itemSize; c++) to[i * from.itemSize + c] = from.getComponent(i, c); geo.setAttribute(n, new T.BufferAttribute(to, from.itemSize)); } /* packed as small integers in the file: opened out before they are moved */ geo.setIndex(x.geometry.index); geo.applyMatrix4(x.matrixWorld); let mat = x.material;
          if (/glass/.test(mat.name)) mat = new T.MeshStandardMaterial({ color: o.night ? 0xffffff : 0xcfd6da, roughness: 0.1, transparent: true, opacity: o.night ? 0.55 : 0.28, depthWrite: false, emissive: o.night ? o.lit || 0xffd9a0 : 0x000000, emissiveIntensity: o.glow ? 1.1 : 0.5 }); else if (/^street_lamp/.test(mat.name) && !/bulb/.test(mat.name)) mat = new T.MeshStandardMaterial({ color: 0x17191b, roughness: 0.62, metalness: 0.15, flatShading: false }); else if (/bulb/.test(mat.name)) mat = new T.MeshBasicMaterial({ color: o.night ? new T.Color(o.lit || 0xffd9a0).multiplyScalar(o.glow ? 7 : 1.4) : 0xe8e6de });
          many(T, scene, geo, mat, at, { cast: !/glass|bulb|shrub|hydrant/.test(x.material.name), reach: /lantern|lamp/.test(x.material.name) ? 190 : 110 }); }); };
      for (const [name, at] of Object.entries(o.list)) put(name, at); if (o.list.planter) put('shrub', o.list.planter); return true; });
  }

  // Bus shelters: a steel frame, glass on three sides, a roof, a bench, and a lit poster at one end. at: [x, y, 0, angle] with the road on -y
  function shelters(T, scene, at, o) {
    if (!at.length) return; const box = (x, y, z, l, w, h) => new T.BoxGeometry(l, w, h).translate(x, y, z), frame = [box(0, 0.1, 2.52, 4.5, 1.75, 0.10)]; for (const x of [-2.1, 0, 2.1]) frame.push(box(x, 0.8, 1.24, 0.07, 0.07, 2.48)); for (const x of [-2.1, 2.1]) frame.push(box(x, -0.55, 1.24, 0.07, 0.07, 2.48)); frame.push(box(0, 0.8, 0.18, 4.2, 0.05, 0.05), box(0, 0.8, 2.3, 4.2, 0.05, 0.05), box(-0.5, 0.55, 0.48, 2.4, 0.34, 0.05), box(-1.5, 0.55, 0.24, 0.05, 0.3, 0.46), box(0.5, 0.55, 0.24, 0.05, 0.3, 0.46), box(2.1, 0.12, 1.28, 0.16, 1.25, 1.95));
    many(T, scene, join(T, frame), new T.MeshStandardMaterial({ color: 0x33383d, roughness: 0.45, metalness: 0.65 }), at);
    many(T, scene, join(T, [box(0, 0.8, 1.25, 4.1, 0.012, 2.0), box(-2.1, 0.12, 1.25, 0.012, 1.2, 2.0)]), new T.MeshStandardMaterial({ color: 0xb8cdd2, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.24, depthWrite: false }), at, { cast: false, order: 11 });
    const c = document.createElement('canvas'); c.width = 512; c.height = 800; const g = c.getContext('2d'); g.scale(2, 2); const gr = g.createLinearGradient(0, 0, 0, 400); gr.addColorStop(0, '#f3efe6'); gr.addColorStop(1, '#d9d2c4'); g.fillStyle = gr; g.fillRect(0, 0, 256, 400); g.fillStyle = '#c1121f'; g.beginPath(); g.arc(128, 165, 74, 0, 6.2832); g.fill(); g.fillStyle = '#141416'; g.textAlign = 'center'; if (window.FBWord) window.FBWord.draw(g, 128, 318, 212, '#141416'); g.font = '500 14px "Space Grotesk",Arial,sans-serif'; g.fillText('MADE FOR THE CITY', 128, 356);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; const face = s => { const p = new T.PlaneGeometry(1.13, 1.8).rotateX(Math.PI / 2).rotateZ(s * Math.PI / 2).translate(2.1 + s * 0.085, 0.12, 1.28); return p; }, one = face(1), two = face(-1), poster = join(T, [one, two]); poster.setAttribute('uv', new T.Float32BufferAttribute([...one.attributes.uv.array, ...two.attributes.uv.array], 2));
    posted(T, scene, poster, at, o, t);
  }
  // What is on a poster: one of the adverts (ads.js), a different one from its neighbour's; without them, the plain Future Basics poster. Lit from
  // behind at night
  function posted(T, scene, poster, at, o, plain, first = 0) { const A = window.FBAds, n = A ? Math.min(A.MOST, at.length) : 0, paper = map => (o.night ? new T.MeshBasicMaterial({ map, color: new T.Color(o.glow ? 1.5 : 1, o.glow ? 1.5 : 1, o.glow ? 1.5 : 1) }) : new T.MeshStandardMaterial({ map, roughness: 0.2 }));
    if (!n) { if (plain) many(T, scene, poster, paper(plain), at, { cast: false }); return; } /* an advert is a photograph, with whites in it: lit from behind it is shown as it is, not brighter, or the glow takes the picture */ const ad = map => (o.night ? new T.MeshBasicMaterial({ map, color: new T.Color(0.86, 0.86, 0.86) }) : new T.MeshStandardMaterial({ map, roughness: 0.32 }));
    for (let k = 0; k < n; k++) many(T, scene, poster, ad(A.texture(T, 'tall', k + first, o.from || 0)), at.filter((_, i) => i % n === k), { cast: false }); }
  // Advertising panels: a poster in a steel frame on a foot, standing across the pavement so that it is read from along the street, one on each
  // face. at: [x, y, 0, the way the street runs]
  function panels(T, scene, at, o) {
    if (!at.length || !window.FBAds) return; const box = (x, y, z, l, w, h) => new T.BoxGeometry(l, w, h).translate(x, y, z);
    many(T, scene, join(T, [box(0, 0, 1.36, 0.15, 1.27, 1.98), box(0, 0, 0.19, 0.11, 0.78, 0.38), box(0, 0, 0.03, 0.42, 1.0, 0.06)]), new T.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.45, metalness: 0.65 }), at);
    const face = s => new T.PlaneGeometry(1.13, 1.8).rotateX(Math.PI / 2).rotateZ(s * Math.PI / 2).translate(s * 0.078, 0, 1.36), one = face(1), two = face(-1), poster = join(T, [one, two]); poster.setAttribute('uv', new T.Float32BufferAttribute([...one.attributes.uv.array, ...two.attributes.uv.array], 2));
    posted(T, scene, poster, at, o, null, 3); // (three on from the shelters', so a panel by a shelter shows something else)
  }

  // Where the streets that are built come to an end: trestles across the road, barred red and white, a lamp on each and a sign on the middle one.
  // at: [x, y, the way out, how wide the road is]
  function closed(T, scene, at, o = {}) {
    if (!at.length) return null; const up = o.ground || (() => 0), canvas = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t; }, own = m => { m.userData.hill = 'own'; m.frustumCulled = false; scene.add(m); return m; };
    const spots = []; for (const [x, y, a, w] of at) { const n = Math.max(2, Math.round(w / 2.7)); for (let i = 0; i < n; i++) { const v = (i - (n - 1) / 2) * (w * 0.92 / n), px = x - Math.sin(a) * v, py = y + Math.cos(a) * v; spots.push([px, py, up(px, py), a, i === Math.floor(n / 2), w * 0.92 / n - 0.16]); } }
    const bars = canvas(256, 32, (g, w, h) => { g.fillStyle = '#f4f1e8'; g.fillRect(0, 0, w, h); g.fillStyle = '#d8411f'; for (let x = -32; x < w; x += 64) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 32, 0); g.lineTo(x + 64, 0); g.lineTo(x + 32, h); g.fill(); } g.fillStyle = 'rgba(30,26,22,.10)'; for (let i = 0; i < 60; i++) g.fillRect((i * 67) % w, (i * 29) % h, 6, 2); }); bars.center.set(0.5, 0.5); bars.rotation = Math.PI / 2; /* along the bar, not up it */ const sign = canvas(256, 160, (g, w, h) => { g.fillStyle = '#f4f1e8'; g.fillRect(0, 0, w, h); g.strokeStyle = '#17181b'; g.lineWidth = 6; g.strokeRect(9, 9, w - 18, h - 18); g.fillStyle = '#17181b'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 54px "Space Grotesk",Arial,sans-serif'; g.fillText('ROAD', w / 2, 54); g.fillText('CLOSED', w / 2, 108); });
    const d = new T.Object3D(); d.rotation.order = 'ZYX'; const put = (geo, mat, list, cast = true) => { const m = own(new T.InstancedMesh(geo, mat, list.length)); list.forEach(([x, y, z, a, sx = 1, sy = 1, sz = 1, ry = 0], i) => { d.position.set(x, y, z); d.rotation.set(0, ry, a); d.scale.set(sx, sy, sz); d.updateMatrix(); m.setMatrixAt(i, d.matrix); }); m.castShadow = cast; m.receiveShadow = true; return m; }, box = new T.BoxGeometry(1, 1, 1), dark = new T.MeshStandardMaterial({ color: 0x55585c, roughness: 0.6, metalness: 0.4 });
    put(box, new T.MeshStandardMaterial({ map: bars, roughness: 0.6 }), spots.flatMap(([x, y, z, a, , w]) => [0.98, 0.60].map(h => [x, y, z + h, a, 0.035, w, 0.20]))); put(box, dark, spots.flatMap(([x, y, z, a, , w]) => [1, -1].flatMap(s => [1, -1].map(k => { const v = s * (w / 2 - 0.16); return [x - Math.sin(a) * v + Math.cos(a) * k * 0.20, y + Math.cos(a) * v + Math.sin(a) * k * 0.20, z + 0.54, a, 0.045, 0.05, 1.14, -k * 0.36]; })))); put(new T.SphereGeometry(0.075, 10, 8), new T.MeshStandardMaterial({ color: 0xffa21f, emissive: 0xff8a0a, emissiveIntensity: 1.3, roughness: 0.3 }), spots.flatMap(([x, y, z, a, , w]) => [1, -1].map(s => { const v = s * (w / 2 - 0.2); return [x - Math.sin(a) * v, y + Math.cos(a) * v, z + 1.16, a]; })), false);
    const mid = spots.filter(s => s[4]), face = new T.PlaneGeometry(1.25, 0.78); face.rotateX(Math.PI / 2); face.rotateZ(-Math.PI / 2); put(box, dark, mid.map(([x, y, z, a]) => [x, y, z + 1.52, a, 0.03, 1.25, 0.78])); put(face, new T.MeshStandardMaterial({ map: sign, roughness: 0.55 }), mid.map(([x, y, z, a]) => [x - Math.cos(a) * 0.05, y - Math.sin(a) * 0.05, z + 1.52, a])); return spots.length;
  }

  window.FBStreet = { trees, lamps, props, shelters, panels, closed, near };
})();
