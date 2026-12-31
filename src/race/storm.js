/* City Circuit: a wet night (docs/race.md, "Rain at night").
 *
 * Four things make it, all drawn here from code:
 *   the city's light  every street lamp and lit shopfront is painted once into one picture of the ground (lightMap). Each surface, each drop of
 *                     rain and each puff of spray reads the light where it stands from that picture, so hundreds of lamps cost what one does.
 *   the wet road      a second view of the city, from under the road looking up (mirror), laid into the tarmac: sharp in the puddles, long
 *                     and broken where the water is only a film.
 *   the rain          streaks round the camera that lean with its speed, bright where a lamp or a headlight catches them.
 *   the spray         what the tyres lift: a plume behind each car, red from its own rain light and white from the lamps of the car behind.
 *
 * In the free city the ground rises and falls, so the light is kept with the height of the ground it falls on (highMap), and there is no second
 * view from under the road: a slope has no one reflection, and a skater's phone has more to draw than a driver's.
 *
 *   FBStorm.create(T, stage, track, { lamps, lit, neon, ground }) → { update(dt, cars, camera, focus), mirror(renderer, scene, camera), dress(scene), dispose() }
 */
(function () {
  'use strict';
  const HALF = 8, WALL = 5, MIRROR = 1; // MIRROR: the layer of things the road reflects
  const rng = seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- the light of the city, from above ----------
  // One picture of the ground: red, green and blue are how much of each falls there, 1 being right under a lamp.
  function lightMap(T, track, o) {
    const P = track.P, all = (o.lamps || []).map(([x, y]) => ({ x, y })), low = (l, k) => l.reduce((v, p) => Math.min(v, p[k]), Infinity), high = (l, k) => l.reduce((v, p) => Math.max(v, p[k]), -Infinity), xs = [low(P, 'x'), high(P, 'x'), low(all, 'x'), high(all, 'x')], ys = [low(P, 'y'), high(P, 'y'), low(all, 'y'), high(all, 'y')], m = 70, x0 = Math.min(...xs) - m, x1 = Math.max(...xs) + m, y0 = Math.min(...ys) - m, y1 = Math.max(...ys) + m, side = Math.max(x1 - x0, y1 - y0), S = o.size || 2048, k = S / side;
    const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.globalCompositeOperation = 'lighter';
    const col = new T.Color(), pool = (x, y, r, hex, a) => { col.setHex(hex); a *= Math.min(1, 0.5 / (col.r * 0.3 + col.g * 0.59 + col.b * 0.11)); /* a white lamp is no brighter than an amber one */ const X = (x - x0) * k, Y = S - (y - y0) * k, R = r * k, gr = g.createRadialGradient(X, Y, 0, X, Y, R), s = q => `rgba(${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)},${(a * q).toFixed(3)})`; for (const [t, q] of [[0, 1], [0.12, 0.86], [0.3, 0.46], [0.55, 0.16], [0.8, 0.04], [1, 0]]) gr.addColorStop(t, s(q)); g.fillStyle = gr; g.fillRect(X - R, Y - R, R * 2, R * 2); };
    for (const [x, y] of o.lamps || []) pool(x, y, 24, o.lit || 0xffc98a, 0.82);
    // shopfronts: warm, white or coloured light spilling over the pavement, some bright, some dark, no two alike
    const r = rng(77), warm = [0xffb765, 0xffe0b0, 0xfff4e2, 0xbfe0ff, ...(o.neon || [0xff3a4a, 0x35d0ff, 0x4dff9a, 0xff7ad9])];
    for (let i = 0; i < track.n; i += 2) for (const s of [-1, 1]) { if (r() < 0.42) continue; const p = P[i], off = (HALF + WALL + 3.5) * s, hot = r(); pool(p.x - p.ty * off, p.y + p.tx * off, 8 + r() * 11, warm[Math.floor(Math.pow(r(), 1.5) * warm.length)], 0.22 + hot * hot * 0.6); }
    const t = new T.CanvasTexture(c); t.colorSpace = T.NoColorSpace; t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.generateMipmaps = false; t.minFilter = t.magFilter = T.LinearFilter;
    return { tex: t, box: new T.Vector4(x0, y0, 1 / side, side / S) };
  }

  // how high the ground is under each point of that picture, where a city has hills
  function highMap(T, box, ground) { const N = 320, a = new Uint16Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) a[j * N + i] = T.DataUtils.toHalfFloat(ground(box.x + (i + 0.5) / N / box.z, box.y + (j + 0.5) / N / box.z) || 0);
    const t = new T.DataTexture(a, N, N, T.RedFormat, T.HalfFloatType); t.minFilter = t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.needsUpdate = true; return t; }

  // a soft, broken puff (for the spray) and a cloud pattern (for the puddles): one small picture, noise in its colours, made once
  function cloud(T) {
    const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), im = g.createImageData(N, N), q = rng(5), lat = [8, 16, 32, 64].map(n => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = q(); return [n, a]; });
    const at = (n, a, u, v) => { const x = u * n, y = v * n, xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), A = (i, j) => a[((j % n + n) % n) * n + ((i % n + n) % n)]; return (A(xi, yi) * (1 - sx) + A(xi + 1, yi) * sx) * (1 - sy) + (A(xi, yi + 1) * (1 - sx) + A(xi + 1, yi + 1) * sx) * sy; };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N, v = y / N; let f = 0, w = 0.5, f2 = 0; lat.forEach(([n, a]) => { f += at(n, a, u, v) * w; f2 += at(n, a, v + 0.37, u + 0.71) * w; w *= 0.5; }); const o = (y * N + x) * 4; im.data[o] = clamp(f / 0.9375, 0, 1) * 255; im.data[o + 1] = clamp(f2 / 0.9375, 0, 1) * 255; im.data[o + 2] = at(lat[3][0], lat[3][1], u, v) * 255; im.data[o + 3] = 255; }
    g.putImageData(im, 0, 0); const t = new T.CanvasTexture(c); t.colorSpace = T.NoColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; return t;
  }

  const LAMPLIGHT = `
    uniform sampler2D uCity, uHigh; uniform vec4 uBox; uniform float uLamps, uHilly;
    float fbUpon(vec3 p){ return uHilly > 0.5 ? p.z - texture2D(uHigh, (p.xy - uBox.xy) * uBox.z).r : p.z; }   // how far above its own ground
    vec3 fbCity(vec2 p){ vec3 c = texture2D(uCity, (p - uBox.xy) * uBox.z).rgb * uLamps; return c / (1.0 + dot(c, vec3(0.18))); }`;
  // chain a change onto a material without losing one it already has; the key keeps differently changed materials from sharing a program
  const chain = (mat, key, fn) => { const was = mat.onBeforeCompile, wasKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.call(mat) : ''; mat.onBeforeCompile = function (sh, r) { if (was) was.call(this, sh, r); fn(sh, r); }; mat.customProgramCacheKey = () => wasKey + '|' + key; mat.needsUpdate = true; };
  const placeV = sh => { if (sh.vertexShader.includes('vFbP')) return; sh.vertexShader = 'varying vec3 vFbP;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 fbp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        fbp = instanceMatrix * fbp;
      #endif
        vFbP = (modelMatrix * fbp).xyz; }`); sh.fragmentShader = 'varying vec3 vFbP;\n' + sh.fragmentShader; };

  // What the lamplight is read from is one set for every run: a figure kept from one run to the next keeps the change made to its materials, and has to find
  // the light of the city it is in now, or none by day. `litOnes`: the materials that have it (a copy of one does not).
  let CITY = null; const litOnes = new WeakSet(), wetOnes = new WeakSet();
  const none = T => { const t = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); t.needsUpdate = true; return t; };
  function create(T, stage, track, o = {}) {
    CITY ||= { uCity: { value: none(T) }, uHigh: { value: none(T) }, uBox: { value: new T.Vector4(0, 0, 1, 1) }, uLamps: { value: 0 }, uHilly: { value: 0 } };
    const { scene } = stage, U = { ...CITY, uNoise: { value: cloud(T) }, uTime: { value: 0 }, uMirror: { value: null }, uPx: { value: new T.Vector2(1, 1) }, uHasMirror: { value: 0 }, uHead: { value: new T.Vector4(0, 0, 0, 0) }, uHeadDir: { value: new T.Vector2(1, 0) }, uCam: { value: new T.Vector3() },
      // day: the lamps are out, and the rain and spray are lit by the sky instead
      uFar: { value: new T.Color(o.haze ?? 0x9aa1a8) }, uAir: { value: new T.Color(o.day ? 0x9ea6b0 : 0x3c4048) } };
    const lm = o.day ? null : lightMap(T, track, { lamps: o.lamps, lit: o.lit, neon: o.neon, size: o.small ? 1024 : 2048 }), hm = lm && o.ground ? highMap(T, lm.box, o.ground) : null; U.uLamps.value = lm ? 1 : 0; if (lm) { U.uCity.value = lm.tex; U.uBox.value.copy(lm.box); } U.uHilly.value = hm ? 1 : 0; if (hm) U.uHigh.value = hm;
    const made = [];

    // ---------- every lit surface takes the city's light ----------
    // Lamps hang about 8 m up over the kerb, so the light is full at the street, gone by the fourth floor, and comes at a wall from the side
    // the picture is brighter on. That one rule is what sets the fronts glowing at their feet and lets them go into the dark above.
    const light = mat => { if (litOnes.has(mat) || !(mat.isMeshStandardMaterial || mat.isMeshLambertMaterial)) return; litOnes.add(mat); chain(mat, 'city', sh => { Object.assign(sh.uniforms, CITY); placeV(sh);
      sh.fragmentShader = LAMPLIGHT + '\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { vec3 fbN = normalize((vec4(normal, 0.0) * viewMatrix).xyz); vec2 fbO = fbN.xy * 5.0; vec3 fbL = fbCity(vFbP.xy + fbO), fbB = fbCity(vFbP.xy - fbO * 0.6); float fbUp = clamp(fbN.z, 0.0, 1.0);
          float fbSide = clamp(0.30 + dot(fbL - fbB, vec3(1.1)), 0.10, 0.52); float fbH = exp(-max(fbUpon(vFbP) - 3.0, 0.0) * 0.19);
          reflectedLight.directDiffuse += diffuseColor.rgb * fbL * mix(fbSide, 1.0, fbUp) * fbH * 2.1 + diffuseColor.rgb * vec3(0.030, 0.034, 0.044) * uLamps; }`); }); };

    // ---------- the wet road ----------
    const wet = (mat, deep) => { if (wetOnes.has(mat)) return; wetOnes.add(mat); light(mat); mat.envMapIntensity = o.film ? 1.7 : 0.25; /* film: with no second view of the street, what the water shows is the sky and the fronts (look.js) */ chain(mat, 'wet' + deep + (o.film ? 'film' : ''), sh => { for (const k of ['uNoise', 'uTime', 'uMirror', 'uPx', 'uHasMirror', 'uFar']) sh.uniforms[k] = U[k]; placeV(sh);
      sh.fragmentShader = `uniform sampler2D uNoise, uMirror; uniform float uTime, uHasMirror; uniform vec2 uPx; uniform vec3 uFar;
        float fbPud; vec2 fbRip;
        // rings where drops land: one to a cell, each on its own clock
        vec2 fbDrops(vec2 p, float t){ vec2 id = floor(p), f = fract(p) - 0.5; float h = fract(sin(dot(id, vec2(41.3, 289.1))) * 45758.5), a = fract(t * (0.9 + h) + h * 7.0); vec2 q = f - (vec2(fract(h * 17.0), fract(h * 31.0)) - 0.5) * 0.5; float d = length(q), w = sin((d - a * 0.42) * 62.0) * smoothstep(0.05, 0.0, abs(d - a * 0.42)) * (1.0 - a); return q / max(d, 1e-3) * w; }
        ` + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          { float a = texture2D(uNoise, vFbP.xy * 0.011).r, b = texture2D(uNoise, vFbP.xy * 0.047).g; fbPud = smoothstep(0.50, 0.60, a * 0.72 + b * 0.32) * ${deep.toFixed(2)};
            float dist = length(vFbP.xy - cameraPosition.xy); fbRip = (fbDrops(vFbP.xy * 4.6, uTime) + fbDrops(vFbP.xy * 7.3 + 9.0, uTime * 1.2)) * smoothstep(22.0, 3.0, dist);
            diffuseColor.rgb *= mix(0.62, 0.30, fbPud); }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = mix(${o.film ? '0.24' : '0.42'}, 0.06, fbPud);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec3 fbUpV = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz); normal = normalize(mix(normal, fbUpV, ${o.film ? 'mix(0.62, 0.95, fbPud)' : 'fbPud * 0.94'})); normal = normalize(normal + (viewMatrix * vec4(fbRip * mix(0.10, 0.34, fbPud), 0.0, 0.0)).xyz); }`)
        .replace('#include <opaque_fragment>', `{ vec3 fbUpV = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz), V = normalize(vViewPosition); float nv = clamp(dot(fbUpV, V), 0.0, 1.0), fr = 0.045 + 0.955 * pow(1.0 - nv, 5.0);
            if (uHasMirror > 0.5) { vec2 uv = gl_FragCoord.xy * uPx; uv.x = 1.0 - uv.x; vec2 d = (normal - fbUpV * dot(normal, fbUpV)).xy; uv += d * vec2(-0.09, 0.13);
              // a film of water draws each lamp out into a long streak; standing water shows the street upside down
              float s = mix(0.085, 0.004, fbPud), lod = mix(2.2, 0.0, fbPud), j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5) - 0.5; vec3 m = vec3(0.0); float w = 0.0;
              for (int i = -3; i <= 3; i++) { float t = (float(i) + j) / 3.0, k = 1.0 - abs(t) * 0.7; m += min(texture2D(uMirror, uv + vec2(0.0, t * s), lod).rgb, vec3(7.0)) * k; w += k; } m /= w;
              float keep = mix(0.80, 1.0, fbPud) * clamp(fr * 2.4 + 0.16, 0.0, 0.94) * ${(0.55 + deep * 0.45).toFixed(2)}; outgoingLight = outgoingLight * (1.0 - keep * 0.75) + m * keep; }
            else if (${o.film ? 'true' : 'false'}) { // no second view: the water shows the light at the end of the street, and each lamp beyond as a streak drawn out towards the eye
              vec2 away = normalize(vFbP.xy - cameraPosition.xy) + (normal - fbUpV * dot(normal, fbUpV)).xy * 0.5; vec3 m = uFar * 0.92; float w = 1.0; for (int i = 1; i <= 5; i++) { float t = float(i) * float(i) * 1.7; m += fbCity(vFbP.xy + away * t) * 0.42; }
              float keep = mix(0.55, 1.0, fbPud) * clamp(fr * 1.7 + 0.05, 0.0, 0.86); outgoingLight = outgoingLight * (1.0 - keep * 0.8) + m * keep; } }
          #include <opaque_fragment>`); }); };

    // ---------- the mirror: the scene again, from under the road ----------
    let target = null, share = 0; const eye = new T.PerspectiveCamera(), flipX = new T.Matrix4().makeScale(-1, 1, 1), flipZ = new T.Matrix4().makeScale(1, 1, -1), size = new T.Vector2();
    eye.matrixAutoUpdate = false; eye.matrixWorldAutoUpdate = false; eye.layers.set(MIRROR);
    // The camera is turned over in the road's surface. A point on the road then lands on the same spot of both pictures, so the road reads
    // its reflection straight from where it is on the screen. (Turning a view over also turns every triangle inside out: the picture is
    // flipped left to right to put them back, and read back the same way.)
    const mirror = (renderer, sc, cam, scale) => { renderer.getDrawingBufferSize(size); U.uPx.value.set(1 / size.x, 1 / size.y); if (!(scale > 0) || o.dry || o.film) { U.uHasMirror.value = 0; return; }
      const w = Math.max(8, Math.round(size.x * scale)), h = Math.max(8, Math.round(size.y * scale));
      if (!target) { target = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter }); share = scale; } else if (target.width !== w || target.height !== h) target.setSize(w, h);
      cam.updateMatrixWorld(); eye.near = cam.near; eye.far = 700; eye.matrixWorld.multiplyMatrices(flipZ, cam.matrixWorld); eye.matrixWorldInverse.copy(eye.matrixWorld).invert(); eye.projectionMatrix.multiplyMatrices(flipX, cam.projectionMatrix); eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
      U.uHasMirror.value = 0; const was = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(target); renderer.clear(); renderer.render(sc, eye); renderer.setRenderTarget(was); renderer.shadowMap.autoUpdate = auto; U.uMirror.value = target.texture; U.uHasMirror.value = 1; };

    // ---------- the rain ----------
    const RAIN = o.small ? 1100 : 2600, rg = new T.InstancedBufferGeometry(); rg.setAttribute('position', new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); rg.setIndex([0, 1, 2, 0, 2, 3]);
    { const q = rng(9), a = new Float32Array(RAIN * 4); for (let i = 0; i < a.length; i++) a[i] = q(); rg.setAttribute('seed', new T.InstancedBufferAttribute(a, 4)); rg.instanceCount = RAIN; }
    const HEADS = `uniform vec4 uHead; uniform vec2 uHeadDir; float fbHead(vec3 p){ vec2 d = p.xy - uHead.xy; float a = dot(d, uHeadDir); if (a < 0.4) return 0.0; float s = abs(d.x * -uHeadDir.y + d.y * uHeadDir.x), w = 0.7 + a * 0.20; return uHead.w * smoothstep(w * 1.5, w * 0.2, s) * smoothstep(60.0, 3.0, a) * smoothstep(5.0, 0.6, fbUpon(p) - a * 0.03); }`;
    const rain = new T.Mesh(rg, new T.ShaderMaterial({ transparent: true, premultipliedAlpha: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, uniforms: { ...U, uVel: { value: new T.Vector3() } },
      vertexShader: `attribute vec4 seed; uniform float uTime; uniform vec3 uCam, uVel, uAir; varying float vA; varying vec3 vL; varying float vY; ${LAMPLIGHT} ${HEADS}
        void main(){ vec3 B = vec3(34.0, 34.0, 15.0); float fall = 13.0 + seed.w * 5.0; vec3 q = vec3(seed.x, seed.y, seed.z) * B; q.z -= uTime * fall; q.x += uTime * 1.6;
          vec3 c = uCam + vec3(0.0, 0.0, 2.5); vec3 p = c + mod(q - c, B) - B * 0.5;   // the box of rain goes with the camera, but each drop stays put in the world
          vec3 rel = vec3(1.6, 0.0, -fall) - uVel; float sp = length(rel); vec3 along = rel / sp; float len = clamp(sp * 0.016, 0.16, 1.1); vec3 toC = normalize(cameraPosition - p), across = normalize(cross(along, toC)); float d = distance(cameraPosition, p);
          vec3 w = p + along * len * position.y + across * position.x * (0.0035 + d * 0.00055); vY = position.y; float up = fbUpon(p); vL = fbCity(p.xy) * exp(-max(up - 7.0, 0.0) * 0.3) * 0.9 + vec3(0.92, 0.95, 1.0) * fbHead(p) * 1.5 + uAir * 0.85; vA = smoothstep(0.7, 2.6, d) * smoothstep(17.0, 9.0, d) * step(0.0, up); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: 'varying float vA, vY; varying vec3 vL; void main(){ float t = vY * (1.0 - vY) * 4.0; gl_FragColor = vec4(vL * vA * t * 0.62, 0.0); }' }));
    rain.visible = !o.dry; rain.frustumCulled = false; rain.renderOrder = 45; scene.add(rain); made.push(rain);

    // ---------- the spray ----------
    const MAX = o.small ? 170 : 380, sg = new T.InstancedBufferGeometry(); sg.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); sg.setIndex([0, 1, 2, 0, 2, 3]);
    const aP = new T.InstancedBufferAttribute(new Float32Array(MAX * 4), 4), aL = new T.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); aP.setUsage(T.DynamicDrawUsage); aL.setUsage(T.DynamicDrawUsage); sg.setAttribute('at', aP); sg.setAttribute('life', aL);
    const mist = new T.Mesh(sg, new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendEquation: T.AddEquation, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, /* the picture's alpha says what the shutter leaves sharp (look.js): light in the air must not change it */ uniforms: U,
      vertexShader: `attribute vec4 at, life; uniform vec3 uAir; varying vec2 vUv; varying float vA, vS; varying vec3 vL; ${LAMPLIGHT} ${HEADS}
        void main(){ float a = life.y, c = cos(a), s = sin(a); vec4 mv = viewMatrix * vec4(at.xyz, 1.0); mv.xy += (mat2(c, s, -s, c) * position.xy) * at.w; vUv = position.xy; vS = life.w; float d = -mv.z; vA = life.x * smoothstep(1.0, 7.5, d);
          vL = uAir * 0.8 + fbCity(at.xy) * 0.42 * exp(-max(fbUpon(at.xyz) - 6.0, 0.0) * 0.15) + vec3(0.95, 0.97, 1.0) * fbHead(at.xyz) * 0.34 + vec3(1.0, 0.045, 0.03) * life.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D uNoise; varying vec2 vUv; varying float vA, vS; varying vec3 vL; void main(){ float r = length(vUv); if (r > 1.0) discard; float n = texture2D(uNoise, vUv * 0.22 + vec2(vS, vS * 1.7)).r, m = texture2D(uNoise, vUv * 0.5 + vec2(vS * 2.3, vS)).g; float a = smoothstep(1.0, 0.05, r + (n - 0.5) * 0.9) * (0.35 + m * 0.9) * vA; a = clamp(a, 0.0, 1.0); gl_FragColor = vec4(vL * a * (0.7 + 0.6 * n), a * 0.86); }` }));
    mist.frustumCulled = false; mist.renderOrder = 42; scene.add(mist); made.push(mist);
    const puffs = []; for (let i = 0; i < MAX; i++) puffs.push({ t: 1, span: 1 }); let next = 0; const wake = new Map();
    const lift = (x, y, z, vx, vy, vz, span, s0, s1, a, red) => { const p = puffs[next = (next + 1) % MAX]; p.t = 0; p.span = span; p.x = x; p.y = y; p.z = z; p.low = 0.2 + (o.ground ? o.ground(x, y) : 0); p.vx = vx; p.vy = vy; p.vz = vz; p.s0 = s0; p.s1 = s1; p.a = a; p.red = red; p.rot = Math.random() * 6.28; p.spin = (Math.random() - 0.5) * 1.6; p.seed = Math.random(); };

    // ---------- the beams of the headlights in the rain ----------
    const beamGeo = new T.ConeGeometry(1, 1, 20, 1, true); beamGeo.translate(0, -0.5, 0); beamGeo.rotateZ(Math.PI / 2); // from its tip at 0 along +x
    const beamMat = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, premultipliedAlpha: true, blending: T.AdditiveBlending, uniforms: { uNoise: U.uNoise, uTime: U.uTime }, vertexShader: 'varying float vT; varying vec3 vN, vV; varying vec3 vW; void main(){ vT = position.x; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform sampler2D uNoise; uniform float uTime; varying float vT; varying vec3 vN, vV, vW; void main(){ float f = pow(abs(dot(vN, vV)), 2.2), n = texture2D(uNoise, vW.xy * 0.11 + vec2(uTime * 0.21, vW.z * 0.2 - uTime * 0.5)).r; gl_FragColor = vec4(vec3(0.93, 0.96, 1.0) * f * exp(-vT * 3.0) * smoothstep(0.0, 0.10, vT) * (0.35 + n) * ${o.day ? '0.05' : '0.15'}, 0.0); }` });
    const beams = new Map();

    // a lamp in the rain has a halo; these are cards at each lamp head, seen by the road as well, which is what draws the long streaks
    if ((o.heads || []).length) { const hg = new T.InstancedBufferGeometry(); hg.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); hg.setIndex([0, 1, 2, 0, 2, 3]); hg.setAttribute('at', new T.InstancedBufferAttribute(new Float32Array(o.heads.flatMap(([x, y, z]) => [x, y, z + (o.ground ? o.ground(x, y) : 0)])), 3)); hg.instanceCount = o.heads.length;
      const halo = new T.Mesh(hg, new T.ShaderMaterial({ transparent: true, depthWrite: false, premultipliedAlpha: true, blending: T.AdditiveBlending, uniforms: { uLit: { value: new T.Color(o.lit || 0xffc98a) } }, vertexShader: 'attribute vec3 at; varying vec2 vUv; varying float vD; void main(){ vec4 mv = viewMatrix * vec4(at, 1.0); vD = -mv.z; mv.xy += position.xy * 4.2; vUv = position.xy; gl_Position = projectionMatrix * mv; }', fragmentShader: 'uniform vec3 uLit; varying vec2 vUv; varying float vD; void main(){ float r = length(vUv); float g = exp(-r * r * 9.0) * 0.20 + exp(-r * 26.0) * 5.0; gl_FragColor = vec4(uLit * g * smoothstep(1.0, 0.7, r) * smoothstep(520.0, 60.0, vD), 0.0); }' }));
      halo.frustumCulled = false; halo.renderOrder = 41; halo.userData.mirror = true; scene.add(halo); made.push(halo); }

    // the one real lamp in the scene: the headlights of the car being followed, on the road, the walls and the car ahead
    const spot = new T.SpotLight(0xf2f6ff, 0, 75, 0.38, 1, 1.35); spot.target.position.set(1, 0, 0); scene.add(spot, spot.target); spot.layers.enable(MIRROR);

    const camWas = new T.Vector3(), vel = new T.Vector3(); let seen = false;
    return { U, light, wet, mirror, MIRROR,
      // everything that is lit takes the city's light, and what stands up is seen in the road
      dress(root) { root.traverse(x => { if (x.isLight) x.layers.enable(MIRROR); if (!(x.isMesh || x.isSprite)) return; const m = [].concat(x.material); m.forEach(k => light(k)); if (x.userData.mirror || (x.isMesh && !m.some(k => k.depthWrite === false))) x.layers.enable(MIRROR); }); },
      update(dt, cars, camera, t, head) {
        U.uTime.value = t; U.uCam.value.copy(camera.position); if (seen && dt > 0) { vel.subVectors(camera.position, camWas).divideScalar(dt); if (vel.length() > 130) vel.set(0, 0, 0); rain.material.uniforms.uVel.value.lerp(vel, 0.3); } camWas.copy(camera.position); seen = true;
        // whose headlights light the air: the player's, or in a film shot the nearest car's
        if (head) { U.uHead.value.set(head.x, head.y, 0.6 + (head.z || 0), 1); U.uHeadDir.value.set(Math.cos(head.h), Math.sin(head.h)); const c = Math.cos(head.h), n = Math.sin(head.h); spot.intensity = o.day ? 0 : o.dry ? 45 : 70; spot.position.set(head.x + c * 2.4, head.y + n * 2.4, 0.75 + (head.z || 0)); spot.target.position.set(head.x + c * 26, head.y + n * 26, 0.1 + (head.far ?? head.z ?? 0)); } else { U.uHead.value.w = 0; spot.intensity = 0; }
        for (const k of cars) { const v = k.v || 0, near = Math.hypot(k.x - camera.position.x, k.y - camera.position.y), c = Math.cos(k.h), s = Math.sin(k.h);
          let b = beams.get(k.model || k); if (!b) { b = [-1, 1].map(() => { const m = new T.Mesh(beamGeo, beamMat); m.frustumCulled = false; m.renderOrder = 43; scene.add(m); made.push(m); return m; }); beams.set(k.model || k, b); }
          b.forEach((m, i) => { m.visible = near < 160 && !o.dry; const L = (k.model && k.model.userData.lamps) || { x: 2.2, y: 0.55, z: 0.55 }, sd = (i ? 1 : -1) * L.y; m.position.set(k.x + c * L.x - s * sd, k.y + s * L.x + c * sd, L.z + (k.z || 0)); m.rotation.set(0, 0.015, k.h); m.scale.set(17, 2.3, 1.5); });
          if (o.dry || v < 9 || near > 140) continue; let q = (wake.get(k.model) || 0) + dt * clamp(v / 55, 0.2, 1.25) * (o.small ? 26 : 58); if (q > 6) q = 6;
          while (q >= 1) { q--; const side = Math.random() < 0.5 ? -1 : 1, f = clamp(v / 70, 0.2, 1.1), g = Math.random(), bk = Math.random() * v * dt;
            // the plume thrown up between and behind the rear wheels, and now and then a low sheet of water off the side of a tyre
            if (g < 0.76) { const sd = side * (0.35 + Math.random() * 0.55); lift(k.x - c * (2.1 + bk) - s * sd, k.y - s * (2.1 + bk) + c * sd, (k.z || 0) + 0.35 + Math.random() * 0.4, c * v * 0.34 - s * sd * 1.6, s * v * 0.34 + c * sd * 1.6, 2.4 + Math.random() * 3.4 * f, 1.0 + Math.random() * 0.8, 0.55, 2.7 + 1.9 * f, (o.day ? 0.085 : 0.17) * f, k.me ? 0.3 : 0.72); }
            else { const fr = Math.random() < 0.5 ? 1.7 : -1.5; lift(k.x + c * fr - s * side * 0.98, k.y + s * fr + c * side * 0.98, (k.z || 0) + 0.14, c * v * 0.5 - s * side * 6.5 * f, s * v * 0.5 + c * side * 6.5 * f, 1.4 + Math.random() * 1.8, 0.34 + Math.random() * 0.2, 0.22, 1.05, (o.day ? 0.24 : 0.42) * f, 0); } }
          wake.set(k.model, q); }
        const P4 = aP.array, L4 = aL.array; let i = 0;
        for (const p of puffs) { if (p.t >= p.span) continue; p.t += dt; if (p.t >= p.span) continue; const u = p.t / p.span, drag = Math.exp(-1.5 * dt); p.vx = p.vx * drag; p.vy *= drag; p.vz = p.vz * drag - 1.5 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z = Math.max(p.low, p.z + p.vz * dt); p.rot += p.spin * dt;
          P4[i * 4] = p.x; P4[i * 4 + 1] = p.y; P4[i * 4 + 2] = p.z; P4[i * 4 + 3] = p.s0 + (p.s1 - p.s0) * Math.pow(u, 0.6); L4[i * 4] = p.a * Math.min(1, u * 9) * (1 - u) * (1 - u * 0.4); L4[i * 4 + 1] = p.rot; L4[i * 4 + 2] = p.red * Math.exp(-u * 4.2); L4[i * 4 + 3] = p.seed; i++; }
        sg.instanceCount = i; mist.visible = i > 0; aP.needsUpdate = true; aL.needsUpdate = true; },
      dispose() { if (target) target.dispose(); if (lm) lm.tex.dispose(); if (hm) hm.dispose(); CITY.uLamps.value = 0; CITY.uHilly.value = 0; CITY.uCity.value = none(T); CITY.uHigh.value = none(T); U.uNoise.value.dispose(); for (const m of made) { if (m.geometry) m.geometry.dispose(); m.material.dispose(); } } };
  }

  // ---------- the weather ----------
  // Every race is run in one of these. Each keeps the city's own colours and changes the sky, the light and the air; two of the six are wet.
  // `odds` is how often it comes up when the player leaves the weather to chance: about one race in five is in the rain.
  const WEATHER = { clear: { name: 'Clear', odds: 30 }, golden: { name: 'Golden hour', odds: 22 }, overcast: { name: 'Overcast', odds: 14 }, dusk: { name: 'Dusk', odds: 14 }, rain: { name: 'Rain', odds: 9 }, storm: { name: 'Rain at night', odds: 11 } };
  // the next race's weather: never the same as the last one, and never rain twice running
  const pick = (last, r = Math.random()) => { const wetOne = k => k === 'rain' || k === 'storm', can = Object.entries(WEATHER).filter(([k]) => k !== last && !(wetOne(k) && wetOne(last))); let q = r * can.reduce((t, [, w]) => t + w.odds, 0); for (const [k, w] of can) { q -= w.odds; if (q < 0) return k; } return can[can.length - 1][0]; };
  // a city's theme in that weather. way: the compass bearing the course sets off on, so a low sun comes from behind and to one side
  const dress = (kind, th, way = 0) => { const day = { ...th, night: 0, sky: th.night ? [0x4a8fd6, 0xd9e6ef] : th.sky, ground: th.night ? 0x8d8c86 : th.ground, clouds: 0.5, haze: undefined }, lit = th.night ? 0xffd6a2 : th.lit || 0xffc88a, turn = d => (way + d + 720) % 360;
    if (kind === 'golden') return { ...day, photoSky: 'gold', sun: [turn(130), 17], sunColor: 0xffc58a, sunPower: 3.7, shade: 0xc9cfe0, fill: 1.35, exposure: 0.98, bloom: 0.26, reflect: 0.95, skyPower: 1.15, haze: 0xd9c4a8, air: 0.00115, grade: { sat: 1.1, contrast: 1.03, tint: 0xfff4e6, vignette: 0.36, grain: 0.03 } };
    if (kind === 'overcast') return { ...day, dull: 1, photoSky: 'grey', sun: [turn(150), 52], sunColor: 0xf2f4f8, sunPower: 0.7, shade: 0xe6eaf0, fill: 2.5, exposure: 1.0, bloom: 0.14, reflect: 0.95, skyPower: 1.35, haze: 0xb4b8bc, air: 0.0018, grade: { sat: 0.94, contrast: 1.05, tint: 0xf8faff, vignette: 0.36, grain: 0.03 } };
    if (kind === 'rain') return { ...day, dull: 1, wet: 1, photoSky: 'grey', lit, sun: [turn(150), 52], sunColor: 0xe6ecf4, sunPower: 0.45, shade: 0xd4dce6, fill: 1.9, exposure: 0.98, bloom: 0.24, reflect: 0.9, skyPower: 1.05, haze: 0x9aa1a8, air: 0.0036, grade: { sat: 0.88, contrast: 1.08, tint: 0xf2f7ff, vignette: 0.44, grain: 0.045 } };
    if (kind === 'dusk') return { ...th, night: 1, glow: 1, photoSky: 'dusk', ground: 0x3a3b42, sun: [turn(35), 5], sunColor: 0xffa468, sunPower: 0.55, shade: 0x8f93c0, fill: 1.15, exposure: 1.12, bloom: 0.42, reflect: 0.75, skyPower: 0.62, clouds: 0, lit, haze: 0x6d6885, air: 0.0016, grade: { sat: 1.08, contrast: 1.05, tint: 0xfaf6ff, vignette: 0.44, grain: 0.04 } };
    if (kind === 'storm') return night(th);
    return { ...day, photoSky: 'day', sun: th.night || !th.sun ? [turn(140), 38] : [th.sun[0], Math.min(th.sun[1], 42)], sunColor: 0xfff0d8, sunPower: 3.5, shade: 0xdce4f2, fill: 1.55, exposure: 0.92, bloom: 0.16, reflect: 0.85, skyPower: 1.2, haze: 0xbfcbd8, air: 0.00085, grade: { sat: 1.05, contrast: 1.02, tint: 0xfffcf6, vignette: 0.3, grain: 0.025 } }; };
  // The free city (game.js, startSkate): each visit has its own weather and time of day, drawn the same way: never the same as last time, and rain about one
  // visit in thirteen. San Francisco has its fog instead of a plain grey day. A run for the prize is always skated in the golden hour. `at`: how the light
  // of the golden hour is set for the street ([way the sun stands from the way the street goes, how high], or none), as circuits.js gives it.
  const ROAM = { golden: 30, clear: 26, overcast: 14, fog: 18, dusk: 20, rain: 8 };
  const outing = (last, foggy, r = Math.random()) => { const can = Object.entries(ROAM).filter(([k]) => k !== last && k !== (foggy ? 'overcast' : 'fog')); let q = r * can.reduce((t, [, w]) => t + w, 0); for (const [k, w] of can) { q -= w; if (q < 0) return k; } return can[can.length - 1][0]; };
  const roam = (kind, th, way, at) => { const low = [(way + (at ? at[0] : 125) + 360) % 360, at ? at[1] : 21];
    if (kind === 'clear') return { ...dress('clear', th, way), sun: [(way + (at ? at[0] : 125) - 12 + 360) % 360, 44], fill: 2.0, exposure: 0.94, bloom: 0.08, reflect: 1.0 };
    if (kind === 'overcast') return { ...dress('overcast', th, way), fill: 2.9, bloom: 0.08, reflect: 1.05 };
    if (kind === 'fog') return { ...dress('overcast', th, way), sunPower: 0.9, fill: 2.9, bloom: 0.10, reflect: 1.0, haze: 0xb9bfc4, air: 0.0060, mist: 1, skyPower: 1.4, grade: { sat: 0.9, contrast: 1.0, tint: 0xfaf9f6, vignette: 0.34, grain: 0.03 } };
    if (kind === 'rain') return { ...dress('rain', th, way), fill: 2.4, bloom: 0.12, reflect: 1.1 };
    if (kind === 'dusk') return { ...dress('dusk', th, way), fill: 1.9, bloom: 0.26 };
    if (kind === 'storm') return { ...night(th), fill: 0.7, bloom: 0.36 };
    return { ...th, photoSky: 'gold', sun: low, sunColor: 0xffd9ad, sunPower: at ? 2.7 : 3.2, fill: at ? 2.6 : 2.1, exposure: at ? 0.98 : 1.0, reflect: 1.05, grade: { sat: 1.12, contrast: 1.04, tint: 0xfff4e4, vignette: 0.4 } }; };
  const mix = (a, b, k) => [16, 8, 0].reduce((v, sh) => v | Math.round(((a >> sh) & 255) * (1 - k) + ((b >> sh) & 255) * k) << sh, 0);
  const night = th => ({ ...th, night: 1, wet: 1, glow: 1, photoSky: null, sky: th.night ? [0x05060a, mix(th.sky[1], 0x2c2a30, 0.78)] : [0x05070d, 0x1a2130] /* a wet night over a city is grey with its own light, not blue */, ground: 0x24262b, sun: [140, 55], sunColor: 0x9fb4dc, sunPower: 0.3, fill: 0.42, exposure: 1.3, reflect: 0.5, bloom: 0.5, clouds: 0, lit: th.night ? 0xffd6a2 : th.lit || 0xffc88a, haze: th.night ? 0x120f1c : 0x0d1219, air: 0.0052, grade: { sat: 1.02, contrast: 1.08, tint: 0xf6f8ff, vignette: 0.5, grain: 0.05 } });

  window.FBStorm = { create, night, lightMap, WEATHER, pick, dress, ROAM, outing, roam };
})();
