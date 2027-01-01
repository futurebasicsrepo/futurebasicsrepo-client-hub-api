/* City Circuit: how the race is lit and drawn (docs/race.md).
 *
 * game.js runs the race and city.js builds the city. This file is the picture: the renderer and its tone, the sky and the light it
 * throws, the sun's shadows following the car, what the paint and the wet road reflect, the glow of lamps and neon, the blur of speed,
 * and the road itself with its lines, kerbs, barriers and start line. It also keeps the frame rate: when a phone cannot hold it, detail
 * is given up a step at a time (resolution, then effects, then shadows) rather than the race slowing down.
 *
 *   FBLook.create(T, { canvas, assets, theme, quality }) → the stage: { scene, renderer, render(camera, frame), resize(w, h), follow(x, y), dispose() }
 *   FBLook.road(T, stage, track, city, guide)            → draws the road and what stands at its edge
 */
(function () {
  'use strict';
  const HALF = 8, WALL = 5;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rng = seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const hex = c => '#' + c.toString(16).padStart(6, '0');
  // detail, from least to most: the screen's sharpness, the shadow map's size (0: none), and whether glow and blur are drawn
  // A photographed sky (src/race/real, from Poly Haven, CC0), for a city whose theme asks for one (photoSky). `sunU` is how far across the picture
  // its sun is, so the picture can be turned until its sun is where the city's sun is; `haze` is its colour at the horizon, for the distance.
  const SKIES = { day: { file: 'sky-day.jpg', sunU: 0.594, haze: 0x9da3b2 }, gold: { file: 'sky-gold.jpg', sunU: 0.609, haze: 0xc9c8c6 }, grey: { file: 'sky-grey.jpg', sunU: 0.47, haze: 0x9a9b9b }, dusk: { file: 'sky-dusk.jpg', sunU: 0.655, haze: 0x6b6784 } }; // gold: a low sun among lit clouds, for the evening and the skate runs
  // mirror: how sharp the wet road's reflection is (a share of the screen; 0: none)
  const MOST = 2.6e6; // the most points a frame is drawn with: a laptop's whole screen at its full sharpness is five million, more than its graphics chip can keep up with
  const LEVELS = [{ dpr: 0.85, shadow: 0, post: false, mirror: 0 }, { dpr: 1.15, shadow: 1024, post: false, mirror: 0.3 }, { dpr: 1.5, shadow: 1024, post: true, mirror: 0.4 }, { dpr: 2, shadow: 2048, post: true, mirror: 0.5 }];

  // Keeping up. A level is what a run is built with, and it stays: taking shadows or the film away part-way through makes every surface be worked out
  // again, which is seen as a stutter, and what is left looks like another game. What gives is sharpness, a seventh or so at a time (STEPS).
  // Only a device that cannot hold twenty-odd frames a second at the last step loses a level.
  // `capped`: the browser itself gives no more than thirty frames a second (an iPhone in Low Power Mode, a battery saver). That is not a slow phone.
  const STEPS = [1, 0.86, 0.74, 0.64];
  // one frame's time, weighed. s: { slow, warm, trim, level }  → '' | 'trim' | 'level': what changed. slow and warm are in ms, so a slow phone is not
  // made to wait longer for being slow: three seconds to settle, then a little under four of slow frames a step
  const weigh = (s, ms, capped) => { if (!(ms < 250) || (s.warm += ms) < 3000) return ''; const want = capped || s.trim > 1 ? 43 : 28; s.slow = ms > want ? s.slow + ms : Math.max(0, s.slow - ms * 1.5);
    if (s.trim < STEPS.length - 1) { if (s.slow > 3700) { s.trim++; s.slow = 0; s.warm = 2000; return 'trim'; } } else if (s.slow > 9000 && s.level > 1) { s.level--; s.slow = s.warm = 0; return 'level'; } return ''; };

  // A skate run holds a third more than a race (its people, their skins, the furniture of the street), and a phone's browser closes a page that holds too
  // much: it reloads it, with nothing said. So on a phone no picture in a crowded scene (o.crowded) is larger than it can show. It is drawn as sharp as a race, with the same edges and shadows.
  const hand = () => { try { return window.matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) < 600; } catch { return false; } };
  const LIGHT = { picture: 1536 };

  const SKY_VERT = 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }';
  // the sky: a colour for straight up and one for the horizon, a sun (or moon) with its glow, clouds by day, stars by night
  const SKY_FRAG = `
    uniform vec3 uTop, uLow, uSunCol, uCloud; uniform vec3 uSun; uniform float uNight, uClouds, uTime, uWet; varying vec3 vDir;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
    float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
    void main(){
      vec3 d = normalize(vDir); float up = clamp(d.z, -0.2, 1.0);
      vec3 col = mix(uLow, uTop, pow(clamp(up, 0.0, 1.0), 0.55));
      col = mix(col, uLow * 0.82, smoothstep(0.0, -0.18, d.z));
      float s = max(dot(d, normalize(uSun)), 0.0);
      col += uSunCol * (pow(s, 8.0) * 0.22 + pow(s, 90.0) * 0.6 + smoothstep(0.9994, 0.9998, s) * (uNight > 0.5 ? 2.2 : 9.0));
      if (uClouds > 0.0 && d.z > 0.02) { vec2 uv = d.xy / (d.z + 0.18) * 1.4 + uTime * 0.004; float c = smoothstep(0.52, 0.86, fbm(uv)) * smoothstep(0.02, 0.3, d.z) * uClouds; col = mix(col, uCloud + uSunCol * 0.12 * s, c); }
      if (uWet > 0.5) { float c = fbm(d.xy / (max(d.z, 0.0) + 0.25) * 1.3 + uTime * 0.01); col = mix(uLow, uTop, smoothstep(0.0, 0.5, d.z)) * (0.65 + c * 0.9); }   // low cloud, lit from under by the city
      else if (uNight > 0.5 && d.z > 0.05) { vec2 g = floor(d.xy / (d.z + 0.4) * 190.0); float st = step(0.9965, hash(g)); col += vec3(st) * (0.5 + 0.5 * hash(g + 3.1)) * smoothstep(0.05, 0.4, d.z); }
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  // A photographed sky: the upper half of the world, three thousand points round. Turned so its sun is where the city's is; down to the horizon it goes into
  // the haze; and the sun itself, which a picture can only show as white, is given back its light, so it glows and shines on what is wet.
  const PHOTO_FRAG = `
    uniform sampler2D tSky; uniform vec3 uSun, uHaze; uniform vec2 uAt; uniform float uPower, uGlow, uMist; varying vec3 vDir;
    void main(){ vec3 d = normalize(vDir); float up = asin(clamp(d.z, -1.0, 1.0)) / 1.5707963, u = uAt.x + (atan(d.x, d.y) - uAt.y) / 6.2831853;
      vec3 col = texture2D(tSky, vec2(fract(u), clamp(up, 0.004, 0.996))).rgb * uPower; float s = max(dot(d, normalize(uSun)), 0.0), l = dot(col, vec3(0.3, 0.6, 0.1));
      col *= 1.0 + uGlow * 1.6 * smoothstep(0.80, 1.25, l) * smoothstep(0.80, 1.0, s) + uGlow * 7.0 * smoothstep(0.9988, 0.9997, s);
      // the haze over the far end of the street, the same as the far end of the street goes into; under a grey sky it stands higher, and in fog it is most of the sky
      col = mix(col, uHaze, max(0.62 * (1.0 - smoothstep(-0.01, mix(0.09, 0.34, min(uMist * 2.0, 1.0)), up)), smoothstep(0.5, 1.0, uMist) * (1.0 - 0.30 * smoothstep(0.1, 0.8, up))));
      col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;   // so a wide smooth sky has no steps in it
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  // The film. First, what the shutter does (SHUTTER): every point is looked up where it was a moment before, from how far away it is and how
  // the camera has moved, and smeared between the two, as an open shutter smears it: the kerb at the car's side is a streak while the end of
  // the street is still. The car being filmed moves with the camera, so it is kept sharp (its pixels are marked by an alpha of 0). In the
  // film shots the same pass throws what is nearer or further than the subject out of focus.
  const SHUTTER = { uniforms: { tDiffuse: { value: null }, uPeak: { value: 4 }, tDepth: { value: null }, uBack: { value: null }, uWas: { value: null }, uOpen: { value: 0 }, uFocus: { value: 0 }, uLens: { value: 0 }, uNear: { value: 0.6 }, uFar: { value: 9000 }, uAspect: { value: 1 }, uTan: { value: 0.5 }, uShade: { value: 0 }, tNook: { value: null }, uGlow: { value: null }, uSunW: { value: null }, uEye: { value: null }, uThick: { value: 0.001 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uPeak; uniform sampler2D tDiffuse, tDepth, tNook; uniform mat4 uBack, uWas; uniform vec3 uGlow, uSunW, uEye; uniform float uTan, uShade, uThick, uOpen, uFocus, uLens, uNear, uFar, uAspect; varying vec2 vUv;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float away(vec2 uv){ float z = texture2D(tDepth, uv).r; return uNear * uFar / (uFar - z * (uFar - uNear)); }
      vec3 spot(vec2 uv, float d){ return vec3((uv * 2.0 - 1.0) * vec2(uTan * uAspect, uTan) * d, -d); }
      // A point that came out infinite, or as no number at all, would be spread over the whole screen by the glow: it is told by its bits (a test by
      // comparison is optimised away on some machines) and left out.
      bool odd(vec3 c){ uvec3 b = floatBitsToUint(c) & uvec3(0x7f800000u); return b.x == 0x7f800000u || b.y == 0x7f800000u || b.z == 0x7f800000u; }
      void main(){ vec4 here = texture2D(tDiffuse, vUv); if (odd(here.rgb)) here.rgb = vec3(0.0); float j = hash(gl_FragCoord.xy) - 0.5; vec3 col = here.rgb; float deep = 1.0; vec3 air = vec3(0.0);
        // the shade things give each other where they are close (NOOK, below), read from its half-size picture: of the four points nearest, those at this depth
        float far0 = away(vUv); if (uShade > 0.0 && far0 < 160.0) { ivec2 n = textureSize(tNook, 0); vec2 at = vUv * vec2(n) - 0.5, f = fract(at); ivec2 c0 = ivec2(floor(at)); float sum = 0.0, k = 0.0;
          for (int i = 0; i < 4; i++) { ivec2 o = ivec2(i & 1, i >> 1); vec2 s = texelFetch(tNook, clamp(c0 + o, ivec2(0), n - 1), 0).rg; float w = ((o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y) + 0.02) / (0.004 + abs(s.g - far0) / far0); sum += s.r * w; k += w; }
          float lit = dot(col, vec3(0.2126, 0.7152, 0.0722)); deep = mix(1.0, sum / k, uShade * smoothstep(160.0, 60.0, far0) * (1.0 - 0.55 * smoothstep(0.35, 1.6, lit))); } // full sun reaches in where the sky's light does not
        // the air between, lit by the sun it is seen against
        if (uGlow.r > 0.0) { vec4 w = uBack * vec4(vUv * 2.0 - 1.0, 0.5, 1.0); vec3 dir = normalize(w.xyz / w.w - uEye); float to = max(0.0, dot(dir, uSunW)); air = uGlow * (0.55 * pow(to, 5.0) + 0.45 * pow(to, 28.0)) * (1.0 - exp(-min(far0, 2600.0) * uThick)); }
        if (uOpen > 0.0 && here.a > 0.5) { float z = texture2D(tDepth, vUv).r; vec4 n = vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0), w = uBack * n; w /= w.w; vec4 q = uWas * w; vec2 v = (n.xy - q.xy / q.w) * 0.5 * uOpen; float L = length(v); v *= min(1.0, 0.075 / max(L, 1e-5));
          if (L > 0.0008) { vec3 sum = here.rgb; float k = 1.0; for (int i = 0; i < 9; i++) { float t = (float(i) + 0.5 + j) / 9.0 - 0.5; vec4 s = texture2D(tDiffuse, vUv + v * t); float a = 0.02 + s.a; sum += s.rgb * a; k += a; } col = sum / k; } }
        if (uLens > 0.0) { float d = away(vUv), c = clamp(abs(1.0 / uFocus - 1.0 / d) * uLens, 0.0, 0.011); if (c > 0.0009) { vec3 sum = col; float k = 1.0; for (int i = 0; i < 18; i++) { float r = sqrt((float(i) + 0.5) / 18.0), a = float(i) * 2.39996 + j * 6.28; vec2 o = vec2(cos(a), sin(a) * uAspect) * r * c; vec3 s = min(texture2D(tDiffuse, vUv + o).rgb, vec3(9.0)); float sd = away(vUv + o), g = sd < d - 1.5 && abs(sd - uFocus) < 4.0 ? 0.05 : 1.0; g *= 1.0 + dot(s, vec3(0.25)); sum += s * g; k += g; } col = sum / k; } }
        if (odd(col)) col = here.rgb;
        col *= min(1.0, uPeak / max(max(col.r, col.g), max(col.b, 0.001))); // the sun mirrored in flat paint is bright, not a floodlight
        gl_FragColor = vec4(col * deep + air, 1.0); }` };
  // The shade things give each other where they are close: under a car, at the foot of a wall, in the fold of a sleeve. Worked out from the depth
  // of the picture at half its size: round each point, how much of the open sky its neighbours stand in front of. Twelve looks a point, turned
  // differently at each of the sixteen points of a four by four tile; then a pass (SOFT) averages exactly one tile, so no pattern is left.
  const NOOK = `uniform sampler2D tDepth; uniform float uNear, uFar, uAspect, uTan; varying vec2 vUv;
      float away(vec2 uv){ float z = texture2D(tDepth, uv).r; return uNear * uFar / (uFar - z * (uFar - uNear)); }
      vec3 spot(vec2 uv){ float d = away(uv); return vec3((uv * 2.0 - 1.0) * vec2(uTan * uAspect, uTan) * d, -d); }
      void main(){ vec3 p = spot(vUv); float d = -p.z; if (d > 160.0) { gl_FragColor = vec4(1.0, d, 0.0, 1.0); return; }
        vec2 px = 1.0 / vec2(textureSize(tDepth, 0)); vec3 l = p - spot(vUv - vec2(px.x, 0.0)), r = spot(vUv + vec2(px.x, 0.0)) - p, b = p - spot(vUv - vec2(0.0, px.y)), t = spot(vUv + vec2(0.0, px.y)) - p;
        vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t)); // the way the surface faces, from whichever neighbour is on it too
        ivec2 q = ivec2(gl_FragCoord.xy) & 3; int m = (q.x ^ q.y); float turn = float(((m & 1) << 3) | ((q.y & 1) << 2) | (m & 2) | (q.y >> 1)) / 16.0; float sum = 0.0;
        for (int i = 0; i < 12; i++) { float k = (float(i) + 0.35 + 0.6 * turn) / 12.0, a = (turn + float(i) * 0.38197) * 6.2831853, R = i % 3 == 0 ? 1.7 : 0.62; float s = clamp(R * k / (d * uTan * 2.0), px.y * 1.5, 0.16); vec2 at = vUv + vec2(cos(a) / uAspect, sin(a)) * s; if (at.x < 0.0 || at.y < 0.0 || at.x > 1.0 || at.y > 1.0) continue;
          vec3 v = spot(at) - p; float l2 = dot(v, v), up = dot(v, n) - 0.004 - 0.0016 * d; sum += max(0.0, up / sqrt(l2 + 0.0004) - 0.14 /* a round thing is flat triangles: the next one along is no shade */) * 1.16 * clamp(1.6 - l2 / (R * R) * 1.6, 0.0, 1.0); }
        gl_FragColor = vec4(pow(clamp(1.0 - sum / 12.0 * 1.9, 0.0, 1.0), 1.25), d, 0.0, 1.0); }`;
  const SOFT = `uniform sampler2D tNook; varying vec2 vUv; void main(){ ivec2 at = ivec2(gl_FragCoord.xy), n = textureSize(tNook, 0) - 1; vec2 c = texelFetch(tNook, at, 0).rg; float sum = 0.0, k = 0.0, near = 0.012 * c.g + 0.0016 * c.g * c.g;
      for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) { vec2 s = texelFetch(tNook, clamp(at + ivec2(x, y), ivec2(0), n), 0).rg; float w = 1.0 / (1.0 + pow(abs(s.g - c.g) / near, 4.0)) + 0.0001; sum += s.r * w; k += w; } gl_FragColor = vec4(sum / k, c.g, 0.0, 1.0); }`;
  // Then the print (FINAL): colour, contrast, the lens darkening to its corners, a little colour fringe out there, grain, and on a wet night the
  // drops that gather on the glass and are blown back off it.
  const FINAL = { uniforms: { tDiffuse: { value: null }, uSpeed: { value: 0 }, uVig: { value: 0.32 }, uGrade: { value: null }, uTint: { value: null }, uGrain: { value: 0 }, uDrops: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uSpeed, uVig, uGrain, uDrops, uTime, uAspect; uniform vec2 uGrade; uniform vec3 uTint; varying vec2 vUv;
      float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      vec3 drop(vec2 uv, float n, float t){ vec2 g = vec2(uv.x / uAspect, uv.y) * n, id = floor(g), f = fract(g) - 0.5; float h = hash(id), life = fract(h * 13.0 + t * (0.05 + h * 0.10)); vec2 c = (vec2(hash(id + 7.1), hash(id + 3.3)) - 0.5) * 0.6; float r = (0.05 + 0.20 * h * h) * smoothstep(0.0, 0.08, life) * smoothstep(1.0, 0.55, life); vec2 d = f - c; float l = length(d); float on = step(0.52, h) * smoothstep(r, r * 0.55, l); return vec3(-d / max(r, 1e-3) * on, on); }
      void main(){ vec2 uv = vUv; float wet = 0.0;
        if (uDrops > 0.0) { vec3 a = drop(vUv, 9.0, uTime), b = drop(vUv + 3.7, 17.0, uTime * 1.3); vec2 o = a.xy * 0.05 + b.xy * 0.028; uv += o * uDrops; wet = clamp(a.z + b.z, 0.0, 1.0) * uDrops; }
        vec2 c = uv - 0.5; float r2 = dot(c, c); vec2 fr = c * r2 * 0.0035; vec3 col = vec3(texture2D(tDiffuse, uv + fr).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - fr).b);
        if (uSpeed > 0.0) { vec2 e = uv - vec2(0.5, 0.56); float amt = uSpeed * 0.03 * smoothstep(0.25, 0.8, length(e)); vec3 s = col; for (int i = 1; i < 5; i++) s += texture2D(tDiffuse, uv - e * amt * (float(i) / 4.0)).rgb; col = s / 5.0; }
        // drawn at two points to a phone's three, so the edges are brought up a little, and never past what is beside them (no halos)
        { vec2 px = 1.0 / vec2(textureSize(tDiffuse, 0)); vec3 n = texture2D(tDiffuse, uv + vec2(0.0, px.y)).rgb, s = texture2D(tDiffuse, uv - vec2(0.0, px.y)).rgb, e = texture2D(tDiffuse, uv + vec2(px.x, 0.0)).rgb, w = texture2D(tDiffuse, uv - vec2(px.x, 0.0)).rgb, lo = min(col, min(min(n, s), min(e, w))), hi = max(col, max(max(n, s), max(e, w))); col = clamp(col + (col - (n + s + e + w) * 0.25) * 0.55, lo * 0.94, hi * 1.06); }
        col *= 1.0 + wet * 0.25;
        col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, uGrade.x); col = 0.18 * pow(max(col, vec3(0.0)) / 0.18, vec3(uGrade.y)) * uTint;
        col *= 1.0 - uVig * smoothstep(0.35, 1.0, length(vUv - 0.5) * 1.35);
        float g = hash(vUv * 917.0 + fract(uTime) * 31.7) - 0.5; col *= 1.0 + g * uGrain * 2.2; col += max(g, 0.0) * uGrain * 0.012; gl_FragColor = vec4(max(col, vec3(0.0)), 1.0); }` };

  // whether surfaces show their finest wear and relief: not at the lowest quality, where a slow phone needs the time (fronts.js asks too)
  const rich = window.FBRich = { value: 1 };
  const mark = { value: 1 }; // one for every race: a model kept from one run to the next (the skater) keeps answering to it
  async function create(T, o) {
    const th = o.theme || {}, night = Boolean(th.night), wet = Boolean(th.wet), canvas = o.canvas, A = (o.assets || '') + '/vendor/three/examples/jsm/';
    let PP = null; try { const [ec, rp, bp, sp, op, ps] = await Promise.all(['EffectComposer', 'RenderPass', 'UnrealBloomPass', 'ShaderPass', 'OutputPass', 'Pass'].map(f => import(A + 'postprocessing/' + f + '.js'))); PP = { EffectComposer: ec.EffectComposer, RenderPass: rp.RenderPass, UnrealBloomPass: bp.UnrealBloomPass, ShaderPass: sp.ShaderPass, OutputPass: op.OutputPass, FullScreenQuad: ps.FullScreenQuad }; } catch (e) { PP = null; }
    let Sun = null; try { Sun = (await import(A + 'lights/SunLight.js')).SunLight; } catch { /* the plain one, below */ }
    const renderer = new T.WebGLRenderer({ canvas, antialias: !o.bare, powerPreference: 'high-performance' }); window.FBLook.drawn.clear();
    let about = ''; try { const gl = renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info'); about = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).slice(0, 60) + ', pictures to ' + gl.getParameter(gl.MAX_TEXTURE_SIZE); } catch { /* it is only for saying what went wrong */ }
    const thin = hand(), light = Boolean(o.crowded) && thin; if (light || o.bare) renderer.capabilities.maxTextureSize = Math.min(renderer.capabilities.maxTextureSize, o.bare ? 1024 : LIGHT.picture); /* bare (game.js, trouble): what is tried last on a device that keeps losing the picture */ // three.js scales down whatever is larger as it is sent to the graphics chip
    if (window.FBPictures) window.FBPictures.ready(renderer, o.assets || '');
    canvas.style.background = '#14110f'; // the edge of a head of hair is let half through (face.js), and where nothing is drawn after it the page shows there: better dark than white
    renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = th.exposure ?? (night ? 1.25 : 0.78);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap;
    const scene = new T.Scene();

    // ---------- the sky and the light it gives ----------
    const [az, el] = th.sun || (night ? [140, 48] : [215, 40]), ra = az * Math.PI / 180, re = el * Math.PI / 180, sunDir = new T.Vector3(Math.sin(ra) * Math.cos(re), Math.cos(ra) * Math.cos(re), Math.sin(re));
    const top = new T.Color((th.sky || [0x4f9fe8, 0xdff1ff])[0]), low = new T.Color((th.sky || [0x4f9fe8, 0xdff1ff])[1]), sunCol = new T.Color(th.sunColor ?? (night ? 0xbfd0ff : 0xfff1d6));
    const skyMat = () => new T.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: T.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { uTop: { value: top }, uLow: { value: low }, uSunCol: { value: sunCol }, uCloud: { value: new T.Color(th.cloud ?? 0xffffff) }, uSun: { value: sunDir }, uNight: { value: night ? 1 : 0 }, uClouds: { value: th.clouds ?? (night ? 0 : 0.55) }, uTime: { value: 0 }, uWet: { value: wet && night ? 1 : 0 } } });
    const sky = new T.Mesh(new T.SphereGeometry(1, 32, 16), skyMat()); sky.scale.setScalar(6000); sky.renderOrder = -100; sky.frustumCulled = false; sky.userData.hill = 'own'; scene.add(sky);
    scene.fog = th.air ? new T.FogExp2(new T.Color(th.haze ?? low.getHex()), th.air) : new T.Fog(low.clone().lerp(top, 0.25), night ? 300 : 700, night ? 3200 : 6500);
    const hemi = new T.HemisphereLight(th.shade != null ? new T.Color(th.shade) : top.clone().lerp(new T.Color(0xffffff), night ? 0.2 : 0.55), new T.Color(th.ground ?? 0x8a8a84), th.fill ?? (night ? 2.1 : 0.95)); hemi.position.set(0, 0, 1); scene.add(hemi);
    // The sun. Its shadows are kept in two pictures: a sharp one of the ground nearest the camera and a wider one of the street beyond (three.js's SunLight).
    // Each is made to reach a street's length further back towards the sun than three.js would have it, or a tall building out of sight would cast nothing.
    // If that light does not arrive, one plain picture round the car does for both.
    const power = th.sunPower ?? (night ? 0.5 : 2.9), wide = Sun ? new Sun(sunCol, power) : null, sun = wide || new T.DirectionalLight(sunCol, power); sun.castShadow = true; sun.userData.hill = 'own'; scene.add(sun);
    if (wide) { sun.position.copy(sunDir); const s = sun.shadow, fit = s.updateMatrices.bind(s), BACK = 260; s.camera.near = 1; s.camera.far = o.crowded ? 90 : 140; s.bias = -0.00008; s.normalBias = 0.06; s.radius = 1.5;
      s.updateMatrices = (l, cam) => { fit(l, cam); if (cam) for (let i = 0; i < 2; i++) { const c = s.getCamera(i); c.near -= BACK; c.updateProjectionMatrix(); s._updateMatrix(c, s.getMatrix(i), s.getFrustum(i), s.getViewport(i)); } }; }
    else { sun.target.userData.hill = 'own'; scene.add(sun.target);
    const cast = o.crowded ? 72 : 95; /* a skater goes slower than a car: the same map over less ground, so her shadow has edges */ sun.shadow.camera.left = -cast; sun.shadow.camera.right = cast; sun.shadow.camera.top = cast; sun.shadow.camera.bottom = -cast; sun.shadow.camera.near = 20; sun.shadow.camera.far = 700; sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.4; }
    // what shiny things reflect: the same sky, and at night a few bright signs so the wet road and the paint pick up colour
    const pmrem = new T.PMREMGenerator(renderer), envScene = new T.Scene(), envSky = new T.Mesh(new T.SphereGeometry(900, 32, 16), skyMat()); envScene.add(envSky);
    // On a wet night the paint shows the street: two rows of lamps running away each side, lit fronts below them, black road underneath.
    if (wet && night) { const r = rng(33), card = (w, h, x, y, z, c, k) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide })); m.up.set(0, 0, 1); m.position.set(x, y, z); m.lookAt(0, 0, 0); envScene.add(m); }, lit = th.lit || 0xffc88a, neon = th.neon || [0xff3a4a, 0x35d0ff, 0x4dff9a];
      for (let i = -7; i <= 7; i++) for (const s of [-1, 1]) { card(13, 5, i * 34 + 8, s * 34, 46, lit, 26); if (r() < 0.75) card(18 + r() * 14, 7 + r() * 8, i * 34, s * 78, 7 + r() * 5, r() < 0.7 ? 0xffd9a8 : neon[Math.floor(r() * neon.length)], 1.6 + r() * 2.6); }
      card(260, 5, 0, 0, 300, 0x9fb4dc, 1.2); const under = new T.Mesh(new T.CircleGeometry(880, 32), new T.MeshBasicMaterial({ color: 0x020203 })); under.position.z = -30; envScene.add(under); }
    else if (night) { const r = rng(21), cols = th.neon || [0xff2d95, 0x00e5ff, 0xffd23f]; for (let i = 0; i < 18; i++) { const a = r() * Math.PI * 2, m = new T.Mesh(new T.PlaneGeometry(40 + r() * 90, 14 + r() * 50), new T.MeshBasicMaterial({ color: new T.Color(cols[i % cols.length]).multiplyScalar(2.4), side: T.DoubleSide })); m.up.set(0, 0, 1); m.position.set(Math.cos(a) * 320, Math.sin(a) * 320, 16 + r() * 90); m.lookAt(0, 0, 20); envScene.add(m); } }
    // Under the sky, a street: what is below the horizon and just over it is most of what a car's side, a window or a trouser leg has to reflect. A ring of
    // fronts, in the sun on the side that faces it, and the road, both as bright as they would be; at dusk with their windows lit.
    function street() { const r = rng(41), W = 2048, H = 256, c = window.FBLook.mine(document.createElement('canvas')); c.width = W; c.height = H; const g = c.getContext('2d'), stone = [[196, 178, 150], [150, 84, 62], [172, 160, 142], [128, 74, 58], [186, 182, 172], [110, 104, 100]], hot = new T.Color(sunCol), cold = new T.Color(th.haze ?? 0xb8c4d2);
      for (let x = 0; x < W;) { const w = 46 + r() * 120, h = (0.34 + r() * 0.62) * H, b = stone[Math.floor(r() * stone.length)], a = (x + w / 2) / W * Math.PI * 2, face = Math.max(0, -(Math.sin(a) * sunDir.x - Math.cos(a) * sunDir.y)) * Math.cos(re), k = night ? 0.20 : th.dull ? 0.62 : 0.40, s = night || th.dull ? 0.06 : 0.95 * face, lit = b.map((v, i) => Math.min(255, v * (k * [cold.r, cold.g, cold.b][i] ** 0.45 + s * [hot.r, hot.g, hot.b][i] ** 0.45)));
        g.fillStyle = `rgb(${lit.map(Math.round)})`; g.fillRect(x, H - h, w + 1, h); const cw = 11 + r() * 5, ch = 15 + r() * 6; for (let y = H - h + 9; y < H - 40; y += ch) for (let q = x + 7; q < x + w - 9; q += cw) { g.fillStyle = night ? (r() < 0.42 ? '#ffd9a0' : '#14161c') : r() < 0.25 ? 'rgba(205,222,238,.75)' : 'rgba(24,28,34,.72)'; g.fillRect(q, y, cw * 0.52, ch * 0.6); }
        g.fillStyle = night ? (r() < 0.7 ? '#ffcf90' : '#20222a') : 'rgba(22,24,28,.8)'; g.fillRect(x + 4, H - 30, w - 8, 22); x += w; }
      const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; const wall = new T.Mesh(new T.CylinderGeometry(60, 60, 34, 64, 1, true), new T.MeshBasicMaterial({ map: t, side: T.BackSide, alphaTest: 0.5, transparent: false })); wall.rotation.x = Math.PI / 2; wall.position.z = 15; envScene.add(wall);
      const road = new T.Color(0x57534d).multiplyScalar(night ? 0.22 : th.dull ? 0.7 : 0.55).add(hot.clone().multiplyScalar(night || th.dull ? 0.01 : 0.16 * Math.max(0.25, Math.sin(re) * 2))), under = new T.Mesh(new T.CircleGeometry(62, 32), new T.MeshBasicMaterial({ color: road })); under.position.z = -1.4; envScene.add(under); return t; }
    const relight = () => { const pm = new T.PMREMGenerator(renderer), had = scene.environment; scene.environment = pm.fromScene(envScene, 0.02).texture; pm.dispose(); if (had) had.dispose(); };
    scene.environment = pmrem.fromScene(envScene, 0.035).texture; scene.environmentIntensity = th.reflect ?? (night ? 0.9 : 0.45); pmrem.dispose();
    // A real sky, where the city has one: it is what is seen, what the paint and glass reflect, and it tints the shade. It is turned so its sun
    // stands where the city's sun does (the scene is z-up, the picture y-up). If it does not arrive in a few seconds the drawn sky stays.
    let skyPic = null; const ps = th.photoSky && SKIES[th.photoSky] && o.assets ? SKIES[th.photoSky] : null;
    if (ps) { const pic = await new Promise(done => { const t = setTimeout(() => done(null), 6000); new T.TextureLoader().load(o.assets + '/real/' + ps.file, x => { clearTimeout(t); done(x); }, undefined, () => { clearTimeout(t); done(null); }); });
      if (pic) { pic.colorSpace = T.SRGBColorSpace; pic.wrapS = T.RepeatWrapping; pic.generateMipmaps = false; pic.minFilter = pic.magFilter = T.LinearFilter; pic.userData.own = true; // (it is kept at its own size: see below)
        const real = k => new T.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: PHOTO_FRAG, side: T.BackSide, depthWrite: false, depthTest: false, fog: false, uniforms: { tSky: { value: pic }, uSun: { value: sunDir }, uAt: { value: new T.Vector2(ps.sunU, ra) }, uPower: { value: k }, uHaze: { value: new T.Color(th.haze ?? ps.haze) }, uGlow: { value: th.dull || night ? 0 : 1 }, uMist: { value: th.mist ?? (th.dull ? 0.5 : 0) } } });
        sky.material.dispose(); sky.material = real(th.skyPower ?? 1.25); sky.userData.mirror = true; envSky.material.dispose(); envSky.material = real(1); { const cap = renderer.capabilities, was = cap.maxTextureSize; cap.maxTextureSize = Math.max(was, 3072); renderer.initTexture(pic); cap.maxTextureSize = was; } const fronts = street(); relight(); fronts.dispose(); /* off the graphics chip: it has been drawn */ skyPic = pic; scene.environmentIntensity = th.reflect ?? 0.7;
        scene.fog.color.setHex(th.haze ?? ps.haze); } }

    // ---------- glow and speed blur, when the device can afford them ----------
    let composer = null, bloom = null, final = null, shutter = null, nook = null, W = 2, H = 2; const vp = new T.Matrix4(), was = new T.Matrix4(); let hadWas = false, storm = null, odd = false;
    if (PP) { const rt = new T.WebGLRenderTarget(2, 2, { type: T.HalfFloatType, samples: 4 }); rt.depthTexture = new T.DepthTexture(2, 2, T.UnsignedIntType); composer = new PP.EffectComposer(renderer, rt);
      // the street is always drawn into the second of the two pictures the passes hand to and fro (see render): only that one needs smooth edges and depth,
      // which are most of what the pair would hold on the graphics chip
      composer.renderTarget1.samples = 0; composer.renderTarget1.depthBuffer = false; if (composer.renderTarget1.depthTexture) { composer.renderTarget1.depthTexture.dispose(); composer.renderTarget1.depthTexture = null; } const rp = new PP.RenderPass(scene, null); composer.addPass(rp); composer.userData = { rp };
      shutter = new PP.ShaderPass(SHUTTER); shutter.uniforms.uPeak.value = night ? 14 : 2.6; shutter.uniforms.uBack.value = new T.Matrix4(); shutter.uniforms.uWas.value = new T.Matrix4(); shutter.uniforms.uGlow.value = new T.Color(th.sunColor ?? 0xfff1d6).multiplyScalar(night || th.dull ? 0 : 0.12); shutter.uniforms.uSunW.value = sunDir; shutter.uniforms.uEye.value = new T.Vector3(); shutter.uniforms.uThick.value = (th.air || 0.0008) * 1.5; shutter.uniforms.uShade.value = night ? 0.55 : 0.9; { const draw = shutter.render.bind(shutter); shutter.render = (r, write, read, dt, mask) => { shutter.uniforms.tDepth.value = read.depthTexture; if (nook) nook.draw(r, read.depthTexture); draw(r, write, read, dt, mask); }; } composer.addPass(shutter);
      { const u = shutter.uniforms, to = () => new T.WebGLRenderTarget(2, 2, { type: T.HalfFloatType, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter }), a = to(), b = to(), mat = (frag, un) => new T.ShaderMaterial({ vertexShader: SHUTTER.vertexShader, fragmentShader: frag, uniforms: un, depthTest: false, depthWrite: false });
        const look = mat(NOOK, { tDepth: { value: null }, uNear: u.uNear, uFar: u.uFar, uAspect: u.uAspect, uTan: u.uTan }), soft = mat(SOFT, { tNook: { value: a.texture } }), quad = new PP.FullScreenQuad(look); u.tNook.value = b.texture;
        nook = { size(w, h) { a.setSize(w, h); b.setSize(w, h); }, draw(r, depth) { if (!(u.uShade.value > 0)) return; look.uniforms.tDepth.value = depth; quad.material = look; r.setRenderTarget(a); quad.render(r); quad.material = soft; r.setRenderTarget(b); quad.render(r); }, dispose() { a.dispose(); b.dispose(); look.dispose(); soft.dispose(); quad.dispose(); } }; }
      bloom = new PP.UnrealBloomPass(new T.Vector2(2, 2), th.bloom ?? (night ? 0.42 : 0.18), 0.55, night ? 0.9 : 0.96); composer.addPass(bloom); final = new PP.ShaderPass(FINAL); const gr = th.grade || {}; final.uniforms.uGrade.value = new T.Vector2(gr.sat ?? 1, gr.contrast ?? 1); final.uniforms.uTint.value = new T.Color(gr.tint ?? 0xffffff); final.uniforms.uGrain.value = gr.grain ?? 0.02; if (gr.vignette != null) final.uniforms.uVig.value = gr.vignette; composer.addPass(final); composer.addPass(new PP.OutputPass()); }
    // what moves with the camera is marked, so the shutter leaves it sharp. Only while there is a shutter: with the film off (a slower device)
    // the picture goes straight to the page, where an alpha of 0 would let the page show through the car
    const steady = root => root.traverse(x => { if (!x.isMesh) return; for (const m of [].concat(x.material)) { if (m.userData.fbSteady || m.transparent) continue; m.userData.fbSteady = true; const f = m.onBeforeCompile, k = m.customProgramCacheKey ? m.customProgramCacheKey.call(m) : ''; m.onBeforeCompile = function (sh, r) { if (f) f.call(this, sh, r); sh.uniforms.uFbMark = mark; sh.fragmentShader = 'uniform float uFbMark;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = uFbMark;'); }; m.customProgramCacheKey = () => k + '|steady'; m.needsUpdate = true; } });

    // ---------- keeping the frame rate ----------
    const pinned = Number.isInteger(o.quality) ? clamp(o.quality, 0, LEVELS.length - 1) : null; const keep = { slow: 0, warm: 0, trim: 0, level: pinned ?? Math.min(LEVELS.length - 1, o.most ?? 9) }; let level = keep.level, capped = (o.pace || 0) > 28, asked = capped, hold = 0, held = [], lastFrame = 0, down = false, lost = false;
    // the picture taken away by the browser, and given back (game.js waits meanwhile): what was drawn once, for things to reflect, is drawn again
    canvas.addEventListener('webglcontextlost', () => { lost = true; }); canvas.addEventListener('webglcontextrestored', () => { if (thin) return; /* what it was drawn from has been let go of: the game builds it again (game.js) */ lost = false; if (pinned == null && level > 1) keep.level = --level; relight(); down = true; lastFrame = 0; });
    const apply = () => { rich.value = level > 0 ? 1 : 0; const q = LEVELS[level], dpr = Math.max(0.6, STEPS[keep.trim] * Math.min(window.devicePixelRatio || 1, wet ? Math.min(q.dpr, 1.7) : q.dpr, Math.sqrt(MOST / (W * H)))); renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); if (composer) { composer.setPixelRatio(dpr); composer.setSize(W, H); bloom.resolution.set(W * dpr / 2, H * dpr / 2); nook.size(Math.max(2, Math.ceil(W * dpr / 2)), Math.max(2, Math.ceil(H * dpr / 2))); shutter.uniforms.uAspect.value = W / H; final.uniforms.uAspect.value = H / W; } hadWas = false;
      sun.castShadow = q.shadow > 0; const px = wide ? Math.min(q.shadow, thin && !o.crowded ? 1280 : 1536) : q.shadow; /* two pictures side by side hold what one larger one did */ if (px && sun.shadow.mapSize.x !== px) { sun.shadow.mapSize.set(px, px); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } } };
    // ---------- smoke off the tyres, dust off the kerb, sparks off the wall: a small pool of sprites, used again and again ----------
    const puff = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); for (let i = 0; i < 34; i++) { const a = i * 2.4, d = 32 * Math.sqrt(i / 34), r = 13 + (i * 7 % 11), x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, gr = g.createRadialGradient(x, y, 1, x, y, r); gr.addColorStop(0, `rgba(255,255,255,${0.16 + (i * 5 % 7) * 0.03})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); } return new T.CanvasTexture(c); })();
    const bits = []; for (let i = 0; i < 56; i++) { const sp = new T.Sprite(new T.SpriteMaterial({ map: puff, transparent: true, opacity: 0, depthWrite: false })); sp.visible = false; sp.renderOrder = 40; sp.userData.hill = 'own'; scene.add(sp); const b = { sp, life: 0, o: 0 }; bits.push(b); sp.onBeforeRender = (r, s, cam) => { sp.material.opacity = b.add ? b.o : b.o * Math.min(1, Math.max(0, (cam.position.distanceTo(sp.position) - 2.5) / 5)); }; } // a cloud thins out as the camera goes through it
    let next = 0, floor = 0 /* how high the ground is under the car or the skater */; const emit = (x, y, z, o) => { const b = bits[next = (next + 1) % bits.length]; Object.assign(b, { life: o.life, span: o.life, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, s0: o.s0, s1: o.s1, a: o.a, g: o.g || 0, add: Boolean(o.add) }); b.sp.material.rotation = o.add ? 0 : Math.random() * 6.28; b.sp.position.set(x, y, z + floor); b.sp.material.color.set(o.color); b.sp.material.blending = o.add ? T.AdditiveBlending : T.NormalBlending; b.sp.visible = true; };
    const fx = { grit(x, y, k = 1) { emit(x + (Math.random() - 0.5) * 0.3, y + (Math.random() - 0.5) * 0.3, 0.06, { life: 0.45 + Math.random() * 0.25, vz: 0.5, s0: 0.12, s1: 0.75 * k, a: night ? 0.22 : 0.34, color: night ? 0x9aa0b4 : 0xd9d6cf }); }, // small stuff off four small wheels
      smoke(x, y, dusty) { emit(x, y, 0.3, { life: 0.9, vz: 1.4, s0: 0.9, s1: 3.6, a: night ? 0.3 : 0.42, color: dusty ? 0xcbb894 : (night ? 0x9aa0b4 : 0xe6e6e6) }); },
      spout(x, y, k) { const a = Math.random() * 6.28, o = Math.random() * 1.1; emit(x + Math.cos(a) * 0.08, y + Math.sin(a) * 0.08, 0.3, { life: 1.15, vx: Math.cos(a) * o, vy: Math.sin(a) * o, vz: 7.5 * k + 1.5, g: 11, s0: 0.35, s1: 1.5, a: 0.42 * k, color: 0xe6eef2 }); }, // a hydrant with its top knocked off
      steam(x, y, z, k) { emit(x + (Math.random() - 0.5) * 0.5, y + (Math.random() - 0.5) * 0.5, z, { life: 1.0 + k * 0.5, vz: 1.5, s0: 0.35, s1: 1.6 + k * 1.6, a: (night ? 0.16 : 0.22) + k * 0.2, color: k > 0.7 ? 0x3c3c40 : k > 0.45 ? 0x8d8f94 : 0xdcdee2 }); }, // out of a bent nose: white at first, black when it is bad
      sparks(x, y, dx, dy, n = 9) { for (let i = 0; i < n; i++) emit(x, y, 0.15 + Math.random() * 0.4, { life: 0.32 + Math.random() * 0.2, vx: dx * (6 + Math.random() * 10) + (Math.random() - 0.5) * 6, vy: dy * (6 + Math.random() * 10) + (Math.random() - 0.5) * 6, vz: 2 + Math.random() * 4, g: 14, s0: 0.10, s1: 0.03, a: 1, color: 0xffa040, add: true }); },
      update(dt) { for (const b of bits) { if (b.life <= 0) continue; b.life -= dt; if (b.life <= 0) { b.sp.visible = false; continue; } const t = 1 - b.life / b.span, k = b.s0 + (b.s1 - b.s0) * t; b.vz -= b.g * dt; b.sp.position.x += b.vx * dt; b.sp.position.y += b.vy * dt; b.sp.position.z = Math.max(floor - 0.6, b.sp.position.z + b.vz * dt); b.sp.scale.set(k, k, 1); b.o = b.sp.material.opacity = b.a * (1 - t) * (t < 0.1 ? t * 10 : 1); } } };
    const drawable = x => x.isMesh || x.isPoints || x.isLine || x.isSprite, sig = x => { const g = x.geometry, m = [].concat(x.material || [])[0] || {}; let p = x.parent, path = ''; for (let i = 0; i < 2 && p && !p.isScene; i++, p = p.parent) if (p.name) path = p.name + '/' + path; return `${path}${x.name || x.type}:${g && g.attributes && g.attributes.position ? g.attributes.position.count : 0}:${String(m.name || m.type || '').replace('Material', '')}${x.isInstancedMesh ? 'x' + x.count : ''}`; };
    // and what it is one of: everything drawn by the same shader of our own is left out together, since what stops one of them stops them all; a thing drawn by three.js's own
    // shaders is only itself
    const PLAIN = new T.Material().customProgramCacheKey(), kin = x => { const m = [].concat(x.material || [])[0]; let key = ''; try { key = m && m.customProgramCacheKey ? String(m.customProgramCacheKey()) : ''; } catch { key = ''; } if (!key || key === PLAIN) return sig(x); let h = 5381; for (let i = 0; i < key.length; i++) h = (h * 33 ^ key.charCodeAt(i)) >>> 0; return `${String(m.type).replace('Material', '')}~${h.toString(36)}`; };
    /* A phone counts a picture twice: the copy on its graphics chip, and the one in the page that it was sent from. The game draws many of its
     * pictures itself (walls, signs, paintwork, the ground), and a free skate holds about 70 MB of those. So on a phone, once the chip has such a
     * picture and it has stood unchanged for 12 seconds, the page's copy is let go: its canvas is shrunk to a single dot. Nothing on screen changes.
     * Left alone: pictures shared between runs (userData.kept), ones redrawn as you play (userData.live), small ones, and canvases on the page.
     * Pictures loaded from files are kept too, since the next run uses them again. If a picture is redrawn after all, its canvas gets its size
     * back and it is treated as live from then on; that one redraw is missed, and `leaned.missed` counts it so a test can see it. */
    const MAPS = ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'normalMap', 'bumpMap', 'aoMap'], still = new Map(), leaned = window.FBLook.leaned = { n: 0, bytes: 0, missed: 0, files: 0 }; let leanAt = 0;
    const letGo = (t, c) => { const w = c.width, h = c.height; c.width = c.height = 1; leaned.n++; leaned.bytes += w * h * 4; Object.defineProperty(t, 'needsUpdate', { configurable: true, set(v) { if (v !== true) return; delete this.needsUpdate; if (this.image === c && c.width === 1 && c.height === 1) { c.width = w; c.height = h; this.userData.live = true; leaned.missed++; return; } this.needsUpdate = true; } }); };
    const lean = now => { const P = renderer.properties, by = new Map(); scene.traverse(x => { for (const m of [].concat(x.material || [])) for (const k of MAPS) { const t = m[k], c = t && t.image; if (!c || !c.getContext || c.width * c.height < 12e4) continue; const e = by.get(c) || { ok: true, list: new Set() }; by.set(c, e); e.list.add(t); const p = P.get(t); if (c.isConnected || t.userData.kept || t.userData.live || !p.__webglTexture || p.__version !== t.version) e.ok = false; } });
      for (const [c, e] of by) { const v = [...e.list].map(t => t.version).join(), was = still.get(c); if (!e.ok) { still.delete(c); continue; } if (!was || was.v !== v) { still.set(c, { v, at: now }); continue; } if (now - was.at < 12000) continue; still.delete(c); e.list.forEach(t => letGo(t, c)); window.FBLook.drawn.delete(c); }
      // and a picture from a file that lives for this run only: the page keeps its smallest sizes, and fetches the rest again if the chip ever loses its copy (pictures.js)
      const F = window.FBPictures; if (F && F.spare) { const users = new Map(); scene.traverse(x => { for (const m of [].concat(x.material || [])) for (const k of MAPS) { const t = m[k]; if (t && t.isCompressedTexture) users.set(t.source, (users.get(t.source) || new Set()).add(t)); } });
        for (const e of users.values()) { if (e.size !== 1) continue; /* a picture used under two settings shares its size between them: left alone */ const [t] = e; if (t.userData.spared || t.userData.kept || !F.owns(t)) continue; const p = P.get(t); if (!p.__webglTexture || p.__version !== t.version) continue; const n = F.spare(t); if (n) { leaned.files++; leaned.bytes += n; } } } };
    /* Only what is near is drawn, and only that is held on the graphics chip (stream.js). The engine is told how long the lens is in pixels,
     * so a larger or sharper screen draws farther. `fbrace.stream` set to false in the browser's storage turns it off, to compare. */
    let focus = null, streamOff = false; try { streamOff = window.localStorage.getItem('fbrace.stream') === 'false'; } catch { /* no storage: it stays on */ }
    const stream = window.FBStream && !o.bare ? window.FBStream.create({ scene, night, on: !streamOff, budget: thin ? 220e6 : 0 }) : null, lens = camera => (camera && camera.fov ? renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360)) : 0); window.FBLook.streamed = stream ? stream.stats : null; window.FBLook.stream = stream; window.FBLook.info = renderer.info;
    const stage = { scene, renderer, sun, night, wet, theme: th, fx, steady, sunDir, stream, get leaned() { return leaned; }, dull: Boolean(th.dull), set storm(x) { storm = x; }, get storm() { return storm; }, cut() { hadWas = false; }, assets: o.assets || '', get level() { return level; }, get trim() { return keep.trim; }, get capped() { return capped; }, get lost() { return lost || (lost = renderer.getContext().isContextLost()); },
      resize(w, h) { W = Math.max(2, w); H = Math.max(2, h); apply(); },
      // where the car is. (A plain sun's shadows are drawn only round it, so that light is carried along with it.)
      follow(x, y, z = 0) { floor = z; focus = { x, y, z: z + 2 }; if (wide) return; sun.target.position.set(x, y, z); sun.position.set(x + sunDir.x * 320, y + sunDir.y * 320, z + sunDir.z * 320); },
      render(camera, f) { if (lost) return; const now = performance.now(); if (thin && now - leanAt > 5000) { leanAt = now; lean(now); } if (stream) stream.tick(camera.position, now, lens(camera));
        if (hold) { held.push(now - lastFrame); lastFrame = now; if (--hold) return; const h = held.slice(2); capped = Math.min(...h) > 28; keep.slow = 0; } // (below) asked to wait: how fast do frames come with nothing drawn?
        if (down) { down = false; apply(); } // a change of size wipes the canvas, so it is made before a frame is drawn, never after
        sky.position.copy(camera.position); if (sky.material.uniforms.uTime) sky.material.uniforms.uTime.value = now / 1000; /* the drawn sky's clouds drift; a photographed one stands */
        const q = LEVELS[level]; f = f || {}; if (storm && ((level > 1 && keep.trim < 2) || (odd = !odd))) storm.mirror(renderer, scene, camera, q.mirror); // on a slower device the road's reflection is redrawn every other frame
        mark.value = composer && q.post ? 0 : 1;
        if (composer && q.post) { composer.userData.rp.camera = camera; const u = shutter.uniforms; camera.updateMatrixWorld(); vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert());
          // the shutter is open for an eightieth of a second, whatever the device's own frame rate is (f.dt: how much time the drawn movement covers)
          const gap = Math.max(4, f.dt ? f.dt * 1000 : now - (lastFrame || now - 16)); u.uBack.value.copy(vp).invert(); u.uWas.value.copy(was); u.uOpen.value = hadWas ? Math.min(1.6, 12.5 / gap) : 0; was.copy(vp); hadWas = true; u.uNear.value = camera.near; u.uTan.value = Math.tan((camera.fov || 50) * Math.PI / 360) / (camera.zoom || 1); u.uEye.value.setFromMatrixPosition(camera.matrixWorld); u.uFar.value = camera.far; u.uFocus.value = f.focus || 10; u.uLens.value = f.lens || 0;
          final.uniforms.uSpeed.value = clamp(f.speed || 0, 0, 1); final.uniforms.uTime.value = (now / 1000) % 1000; final.uniforms.uDrops.value = f.drops || 0; composer.readBuffer = composer.renderTarget2; composer.writeBuffer = composer.renderTarget1; composer.render(); } else renderer.render(scene, camera);
        // frames that come too slowly for a few seconds running ease the sharpness a step (never while pinned). Before the first step the game holds the
        // picture for a tenth of a second or two and counts: if frames come no faster with nothing to draw, it is the browser that is holding them back
        if (pinned == null && lastFrame) { const ms = now - lastFrame; if (!asked && keep.slow > 3500 && ms > 28 && ms < 38) { asked = true; hold = 7; held = []; } else if (weigh(keep, ms, capped)) { level = keep.level; down = true; } } lastFrame = now; },
      // Everything sent to the graphics chip a little at a time while the city is still being built, not all at once with the first frame: two hundred
      // megabytes in one go is when a phone gives up. rest(): a moment for it to catch up. → false if the browser has taken the picture away
      async send(say = () => {}, rest = () => new Promise(r => setTimeout(r, 0))) { const all = new Set(), gl = renderer.getContext(); if (stream) { scene.updateMatrixWorld(); stream.take(scene); if (focus) stream.settle(focus, renderer.domElement.height / (2 * Math.tan(32 * Math.PI / 180))); } scene.traverseVisible(x => { if (x.layers.mask === 0) return; /* far off: sent when it is come to */ for (const m of [].concat(x.material || [])) for (const k in m) { const t = m[k]; if (t && t.isTexture && !t.isRenderTargetTexture && t.image) all.add(t); } }); let sent = 0, sum = 0, n = 0;
        for (const t of all) { n++; if (stage.lost) return false; const i = t.image, w = i && (i.width || i.videoWidth) || 0, h = i && (i.height || i.videoHeight) || 0; if (!w || (i.complete === false)) continue; say(`sending picture ${n} of ${all.size} (${w}x${h}, ${Math.round(sum / 1e6)} MB so far)`); try { renderer.initTexture(t); } catch { continue; } sent += w * h * 4; sum += w * h * 4; if (sent > 14e6) { sent = 0; gl.flush(); await rest(); } } gl.flush(); await rest(); return !stage.lost; },
      // What a thing is called when it has to be named: for saying what the picture stopped at, and for leaving that thing out the next time
      sig, kin,
      hide(names) { let n = 0; if (names && names.length) scene.traverse(x => { if (drawable(x) && names.includes(kin(x))) { x.visible = false; n++; } }); return n; },
      // After the picture has been lost once, everything is drawn one thing at a time into a corner before the run begins, asking the graphics chip after each whether
      // it is still there. If one of them is what stops it (a shader a phone's chip cannot take), that one is known. → { ok, at: its name, kin: what to leave out, k, n }
      async probe(say = () => {}, rest = () => new Promise(r => setTimeout(r, 0))) {
        const gl = renderer.getContext(), units = []; scene.traverseVisible(x => { if (drawable(x) && !(x.isInstancedMesh && !x.count)) units.push(x); });
        const cam = new T.PerspectiveCamera(60, 1, 0.5, 9000); cam.up.set(0, 0, 1); cam.position.set(0, 0, 30); cam.lookAt(80, 0, 0); cam.layers.enableAll(); cam.updateMatrixWorld();
        const tiny = composer ? new T.WebGLRenderTarget(16, 16, { type: T.HalfFloatType }) : null, was = units.map(x => x.frustumCulled), port = new T.Vector4(); let out = { ok: true, n: units.length }, t0 = performance.now();
        for (const x of units) { x.visible = false; x.frustumCulled = false; }
        try { renderer.setRenderTarget(tiny); if (!tiny) { renderer.getViewport(port); renderer.setViewport(0, 0, 16, 16); renderer.setScissor(0, 0, 16, 16); renderer.setScissorTest(true); }
          for (let k = 0; k < units.length; k++) { const x = units[k], name = sig(x); x.visible = true; say(`drawing ${name} (${k + 1} of ${units.length})`); let threw = false; try { renderer.render(scene, cam); } catch { threw = true; } x.visible = false;
            if (threw || gl.getError() === 0x9242 || gl.isContextLost()) { out = { ok: false, at: name, kin: kin(x), k: k + 1, n: units.length }; break; }
            if (performance.now() - t0 > 14) { await rest(); t0 = performance.now(); if (stage.lost) { out = { ok: false, at: name, kin: kin(x), k: k + 1, n: units.length }; break; } } } }
        finally { units.forEach((x, i) => { x.visible = true; x.frustumCulled = was[i]; }); if (out.ok) { renderer.setRenderTarget(null); if (!tiny) { renderer.setScissorTest(false); renderer.setViewport(port); } } if (tiny) tiny.dispose(); hadWas = false; }
        return out; },
      get about() { return about; },
      dispose() { if (stream) stream.dispose(); if (storm) storm.dispose(); if (skyPic) skyPic.dispose(); renderer.dispose(); if (composer) { composer.dispose(); nook.dispose(); } if (sun.shadow.map) sun.dispose(); scene.traverse(x => { if (x.geometry) x.geometry.dispose(); if (x.material) [].concat(x.material).forEach(m => { for (const k of ['map', 'emissiveMap', 'roughnessMap', 'alphaMap', 'normalMap', 'bumpMap']) if (m[k] && !m[k].userData.kept) { const c = m[k].image; m[k].dispose(); if (c && c.getContext && !c.isConnected) { c.width = c.height = 0; } /* and the picture it was drawn from: a phone counts those too, and is slow to sweep them up */ } m.dispose(); }); }); if (scene.environment) scene.environment.dispose(); for (const c of window.FBLook.drawn) c.width = c.height = 0; window.FBLook.drawn.clear(); } };
    return stage;
  }

  // ---------- the road, and what stands at its edge ----------
  // ---------- wear: what years of traffic and weather do to a street ----------
  // Put into a surface's own shader, in metres across the road (x) and along it (y), so nothing repeats: polished wheel tracks and rubber,
  // repairs with their sealed edges, tar snakes, joints between the lanes, cracks from a photograph, and dirt gathering at the edges.
  // The noise is read from one small picture (red: a random value a metre, smoothed; green: three sizes of it added up), not worked out.
  const NOISE = `uniform sampler2D uWorn; uniform float uRich; float wh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float wn(vec2 p){ return texture2D(uWorn, p / 64.0).r; } float wf(vec2 p){ return texture2D(uWorn, p / 64.0).g; }`;
  let grainOf = null;
  const noise = T => { if (grainOf) return grainOf; const N = 64, K = 4, S = N * K, q = rng(907), v = new Float32Array(N * N).map(() => q()), d = new Uint8Array(S * S * 4), at = (x, y) => { x = ((x % N) + N) % N; y = ((y % N) + N) % N; const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); const a = v[j * N + i], b = v[j * N + (i + 1) % N], c = v[((j + 1) % N) * N + i], e = v[((j + 1) % N) * N + (i + 1) % N]; return a + (b - a) * f + (c - a + (a - b - c + e) * f) * g; };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = x / K, w = y / K, o = (y * S + x) * 4; d[o] = at(u, w) * 255; d[o + 1] = (at(u, w) * 0.55 + at(u * 2 + 7, w * 2 + 7) * 0.29 + at(u * 4 + 3, w * 4 + 3) * 0.16) * 255; d[o + 3] = 255; }
    const t = new T.DataTexture(d, S, S); t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return (grainOf = t); };
  const WEAR = {
    tar: `if (uRich > 0.5) { vec2 m = vWear; float px = max(fwidth(m.x), 1e-4), py = max(fwidth(m.y), 1e-4), fine = 1.0 - smoothstep(0.02, 0.16, px); vec3 c = diffuseColor.rgb; float ax = abs(m.x);
      c *= 0.80 + 0.42 * wf(vec2(m.x * 0.35, m.y * 0.045)); c *= 0.90 + 0.20 * wn(vec2(m.x * 1.9, m.y * 0.21) + 11.0);
      // repairs: a rectangle of newer or older tar here and there, its edge sealed in black
      float seal = 0.0; for (int k = 0; k < 2; k++) { float L = k == 0 ? 23.0 : 41.0; float id = floor(m.y / L + float(k) * 0.37), who = wh(vec2(id, 3.0 + float(k) * 9.0)); vec2 mid = vec2((wh(vec2(id, 5.0)) - 0.5) * 11.0, (id - float(k) * 0.37 + 0.5) * L), hf = vec2(0.7 + 1.5 * wh(vec2(id, 8.0)), k == 0 ? 1.4 + 3.4 * who : 6.0 + 9.0 * who); vec2 e = hf - abs(m - mid) - 0.05 * wn(m * 1.7); float in2 = smoothstep(-px, px, e.x) * smoothstep(-py, py, e.y) * step(0.60, wh(vec2(id, 12.0))); c *= mix(1.0, who > 0.5 ? 0.72 : 1.20, in2); float edge = min(abs(e.x), abs(e.y)); seal = max(seal, step(0.60, wh(vec2(id, 12.0))) * smoothstep(0.055 + px, 0.03, edge) * step(-0.08, min(e.x, e.y))); }
      // tar snakes: cracks filled with bitumen, wandering across and along
      float sn = abs(m.y / 9.0 + 0.16 * wf(vec2(m.x * 0.5, floor(m.y / 9.0) * 3.1)) * 2.0 - floor(m.y / 9.0) - 0.5) * 9.0; seal = max(seal, smoothstep(0.045 + py, 0.02, sn) * step(0.55, wh(vec2(floor(m.y / 9.0), 21.0))) * step(wn(vec2(m.x * 0.4, floor(m.y / 9.0))), 0.66));
      { float jx = m.x < 0.0 ? -1.0 : 1.0; float d = abs(m.x - jx * 3.02 - 0.10 * (wf(vec2(jx * 7.0, m.y * 0.22)) - 0.5)); seal = max(seal, smoothstep(0.035 + px, 0.012, d) * smoothstep(0.35, 0.6, wn(vec2(jx, m.y * 0.06)))); }
      c = mix(c, vec3(0.018, 0.018, 0.020), seal * 0.62 * (0.30 + 0.70 * fine));
      // photographed cracks, in stretches
      float bad = smoothstep(0.50, 0.70, wn(vec2(m.x * 0.16, m.y * 0.035) + 31.0)); vec3 ck = texture2D(uCracks, vec2(m.x + 1.25, m.y) / vec2(3.4, 3.1) + vec2(0.31 * floor(m.y / 27.0), 0.0)).rgb; c *= mix(vec3(1.0), 4.0 * ck * ck, 0.9 * bad);
      // the wheels' line: dark with rubber, polished; a drip of oil down the middle of each lane
      float track = exp(-pow((ax - 0.95 + 0.5 * (wn(vec2(2.0, m.y * 0.012)) - 0.5)) / 0.55, 2.0)), marks = smoothstep(0.62, 0.85, wn(vec2(m.x * 6.0, m.y * 0.03 + 5.0))) * exp(-pow(m.x / 3.2, 2.0)); fbWorn = clamp(track * 0.75 + marks * 0.45, 0.0, 1.0); c *= 1.0 - 0.30 * fbWorn * (0.6 + 0.4 * wn(vec2(m.x * 9.0, m.y * 0.4)));
      c *= 1.0 - 0.13 * exp(-pow((ax - 5.3) / 0.35, 2.0)) * wn(vec2(m.x, m.y * 0.13));
      // the edge: dust and grit the tyres never sweep
      float dust = smoothstep(4.6, 7.4, ax) * (0.35 + 0.65 * wf(vec2(m.x * 1.4, m.y * 0.3))); c = mix(c, vec3(dot(c, vec3(0.33))) * vec3(1.25, 1.14, 0.98) + vec3(0.012, 0.010, 0.007), dust * 0.55); c *= 1.0 + (wh(floor(m * 26.0)) - 0.5) * 0.5 * dust * fine;
      diffuseColor.rgb = c; fbWorn = clamp(fbWorn * 0.8 + seal * 0.8, 0.0, 1.0); }`,
    pave: `{ vec2 m = vWear; float ax = abs(m.x); vec3 c = diffuseColor.rgb; float px = max(fwidth(m.x), fwidth(m.y)), fine = 1.0 - smoothstep(0.03, 0.2, px); c *= 0.80 + 0.40 * wf(m * vec2(0.5, 0.22)); c *= 0.92 + 0.16 * wh(floor(m / vec2(0.625, 0.625)) + 3.0) * fine;
      float gum = smoothstep(0.80, 0.90, wn(m * 3.3)) * fine; c *= 1.0 - 0.30 * gum; float spill = smoothstep(0.62, 0.80, wf(m * vec2(0.42, 0.42) + 19.0)); c *= 1.0 - 0.22 * spill; c *= mix(0.62, 1.0, smoothstep(${HALF}.0, ${HALF}.7, ax)) ; c *= mix(0.50, 1.0, smoothstep(${HALF + WALL}.0, ${HALF + WALL - 1}.3, ax)); diffuseColor.rgb = c; }`,
    paint: `{ vec2 m = vWear; float wear = wf(m * vec2(5.3, 2.1)) * 0.45 + wn(m * vec2(41.0, 23.0)) * 0.37 + wn(m * vec2(97.0, 61.0)) * 0.18, old = 0.30 + 0.22 * wn(vec2(m.x * 0.3, m.y * 0.04)); diffuseColor.a *= smoothstep(old - 0.10, old + 0.12, wear) * 0.35 + 0.60 * smoothstep(old - 0.26, old - 0.04, wear); diffuseColor.rgb *= 0.74 + 0.30 * wf(m * vec2(1.3, 0.35) + 5.0); }`,
    kerb: `{ vec2 m = vWear; float ax = abs(m.x) - ${HALF - 1}.1; vec3 c = diffuseColor.rgb; float chip = smoothstep(0.50, 0.64, wf(m * vec2(4.0, 2.2))); c = mix(vec3(dot(c, vec3(0.3, 0.6, 0.1))), c, 0.84); c = mix(c, vec3(0.30, 0.285, 0.26), chip * 0.7); c *= 0.42 + 0.52 * wf(m * vec2(1.6, 0.5) + 3.0); c *= 1.0 - 0.45 * smoothstep(0.52, 0.8, wn(vec2(m.x * 3.0, m.y * 0.16) + 8.0)) * smoothstep(0.9, 0.1, ax); float j = abs(fract(m.y / 1.0) - 0.5); c *= 1.0 - 0.5 * smoothstep(0.485, 0.498, j); c *= mix(0.6, 1.0, smoothstep(0.0, 0.14, ax)); diffuseColor.rgb = c; }`,
    wall: `{ vec2 m = vWear; vec3 c = diffuseColor.rgb; float up = m.x; c *= 0.74 + 0.34 * wf(vec2(m.y * 0.5, up * 2.0)); float run = wn(vec2(m.y * 7.0, up * 0.7)) * wn(vec2(m.y * 1.1, 4.0)); c *= 1.0 - 0.34 * smoothstep(0.28, 0.6, run); float scuff = smoothstep(0.66, 0.78, wn(vec2(m.y * 0.35, up * 11.0))) * smoothstep(0.75, 0.35, up) * wn(vec2(m.y * 2.0, up * 3.0)); c = mix(c, vec3(0.02), scuff * 0.75); c *= mix(0.42, 1.0, smoothstep(0.0, 0.38, up)); float j = abs(fract(m.y / 4.0) - 0.5) * 4.0; c *= 1.0 - 0.65 * smoothstep(1.975, 1.99, j); float chip = smoothstep(0.76, 0.82, wf(vec2(m.y * 1.3, up * 5.0) + 9.0)); c = mix(c, vec3(0.36, 0.35, 0.33), chip * 0.8); diffuseColor.rgb = c; }`,
  };
  const worn = (mat, kind, uniforms) => { const was = mat.onBeforeCompile, key = mat.customProgramCacheKey ? mat.customProgramCacheKey.call(mat) : ''; mat.onBeforeCompile = function (sh, r) { if (was) was.call(this, sh, r); Object.assign(sh.uniforms, uniforms || {}, { uWorn: { value: grainOf }, uRich: window.FBRich }); sh.vertexShader = 'attribute vec2 wear; varying vec2 vWear;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWear = wear;');
    sh.fragmentShader = 'varying vec2 vWear; float fbWorn = 0.0;\n' + (kind === 'tar' ? 'uniform sampler2D uCracks;\n' : '') + NOISE + '\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + WEAR[kind]).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>' + (kind === 'tar' ? '\nroughnessFactor *= 1.0 - 0.22 * fbWorn;' : '')); }; mat.customProgramCacheKey = () => key + '|worn-' + kind; return mat; };

  // Where the grandstand goes: as near the start as there is a straight long enough, on either side, with no part of it over the road or its barriers
  // and, if it can be had, none of it inside a building. It faces the road. null: nowhere, and there is none.
  function standSpot(track, real) { const { P, n } = track, clear = HALF + WALL + 0.9, plots = []; const RX = real && real.version >= 2 ? 6 : 5, s0 = P[0]; for (const row of (real && real.buildings) || []) { const q = []; for (let i = RX; i + 1 < row.length; i += 2) q.push([row[i] / 10, row[i + 1] / 10]); if (q.length > 2 && Math.hypot(q[0][0] - s0.x, q[0][1] - s0.y) < 420) plots.push(q); }
    const inside = (q, x, y) => { let on = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i][1] > y) !== (q[j][1] > y) && x < (q[j][0] - q[i][0]) * (y - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) on = !on; return on; };
    let second = null; for (const len of [46, 34, 24]) for (let k = 0; k < 44; k++) { const step = (k % 2 ? 1 : -1) * Math.ceil(k / 2), i = ((step - 4) % n + n) % n, p = P[i]; for (const side of [1, -1]) { const a = Math.atan2(p.ty, p.tx) + (side < 0 ? Math.PI : 0), cs = Math.cos(a), sn = Math.sin(a), d = HALF + WALL + 2.5, x = p.x - sn * d, y = p.y + cs * d; let ok = true, built = 0;
          for (let u = -len / 2 - 1; u <= len / 2 + 1 && ok; u += 3) for (const v of [-0.9, 3, 7, 11.4]) { const X = x + cs * u - sn * v, Y = y + sn * u + cs * v; if (P.some(q => { const t = clamp((X - q.x) * q.tx + (Y - q.y) * q.ty, 0, q.d); return Math.hypot(X - q.x - q.tx * t, Y - q.y - q.ty * t) < clear; })) { ok = false; break; } if (plots.some(q => inside(q, X, Y))) built++; }
          if (ok && !built) return { x, y, a, len, i, side }; if (ok && (!second || built < second.built)) second = { x, y, a, len, i, side, built }; } }
    return second && second.built < 6 ? second : null; }

  function road(T, stage, track, city, guide, real, o = {}) { // o.open: an open street (the skate run): no race barriers, catch fence or start line, and plain stone kerbs
    const { scene, night } = stage, th = (city && city.theme) || {}, { P, n } = track, r = rng(3); noise(T);
    const tex = (w, h, draw, repeat) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; if (repeat) t.repeat.set(repeat[0], repeat[1]); return t; };
    // a strip along the road between two offsets from its centre line, at height z (or standing up, from z to z2); u runs across, v along
    const strip = (inner, outer, z, mat, o = {}) => { const pos = [], uv = [], col = [], idx = [], wr = [], per = o.per || 8, keep = o.keep, color = o.color, sg = o.flip ? -1 : 1; let k = 0;
      for (let i = 0; i < n; i++) { if (keep && !keep(i)) continue; const a = P[i], b = P[(i + 1) % n], c = color ? color(i) : null, z2 = o.z2 ?? z;
        pos.push(a.x - a.ty * inner, a.y + a.tx * inner, z, a.x - a.ty * outer, a.y + a.tx * outer, z2, b.x - b.ty * inner, b.y + b.tx * inner, z, b.x - b.ty * outer, b.y + b.tx * outer, z2); { const w0 = z2 !== z ? z : inner, w1 = z2 !== z ? z2 : outer; wr.push(w0, a.s, w1, a.s, w0, a.s + a.d, w1, a.s + a.d); }
        if (o.along) uv.push(sg * a.s / per, 0, sg * a.s / per, 1, sg * (a.s + a.d) / per, 0, sg * (a.s + a.d) / per, 1); else uv.push(0, a.s / per, 1, a.s / per, 0, (a.s + a.d) / per, 1, (a.s + a.d) / per); if (c) for (let q = 0; q < 4; q++) col.push(c.r, c.g, c.b); idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); k += 4; }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('wear', new T.Float32BufferAttribute(wr, 2)); if (col.length) g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
      const m = new T.Mesh(g, mat); m.renderOrder = o.order ?? Math.round(z * 100); m.receiveShadow = o.receive !== false; if (o.cast) m.castShadow = true; scene.add(m); return m; };
    const ground = o => new T.MeshStandardMaterial({ depthWrite: false, side: T.DoubleSide, roughness: 0.95, metalness: 0, ...o });

    // tarmac: fine grain, a few patches and seams. At night it is wet, so it mirrors the lamps and the signs.
    const tarmac = tex(256, 256, (g, w, h) => { g.fillStyle = '#8a8a8c'; g.fillRect(0, 0, w, h); for (let i = 0; i < 9000; i++) { const v = 105 + Math.floor(r() * 80); g.fillStyle = `rgb(${v},${v},${v + 2})`; g.fillRect(r() * w, r() * h, 1.4, 1.4); } for (let i = 0; i < 7; i++) { g.fillStyle = `rgba(60,60,64,${0.1 + r() * 0.14})`; g.fillRect(r() * w, r() * h, 20 + r() * 80, 8 + r() * 40); } g.strokeStyle = 'rgba(40,40,44,.5)'; g.lineWidth = 1; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(r() * w, 0); g.lineTo(r() * w, h); g.stroke(); } }, [2, 1]);
    const tar = new T.Color(th.night ? 0x70727e : 0x86837d), tints = Object.entries(th.tint || {}).map(([k, v]) => [new RegExp(k, 'i'), new T.Color(v).multiplyScalar(2.1)]), tarAt = i => { const hit = tints.find(t => t[0].test(track.street(i))); return hit ? hit[1] : tar; };
    const tarMat = ground({ map: tarmac, vertexColors: true, roughness: night ? 0.34 : 0.88, metalness: night ? 0.12 : 0, envMapIntensity: night ? 1.5 : 0.22 });
    const cracks = { value: new T.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1) }; cracks.value.needsUpdate = true; worn(tarMat, 'tar', { uCracks: cracks }); if (stage.assets) new T.TextureLoader().load(stage.assets + '/real/road-cracks.jpg', t => { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; cracks.value = t; }, undefined, () => {});
    strip(-HALF, HALF, 0.02, tarMat, { color: tarAt, per: 12 }); stage.wetOnes = [[tarMat, 1]];
    // Photographed surfaces (src/race/real, from Poly Haven, CC0) take the place of the drawn ones when they arrive: race-track asphalt with
    // the relief of its stones, so the sun glints off it, and concrete pavers each side. A picture covers a few metres and repeats.
    const photo = (name, repeat, into, tint, relief) => { if (!stage.assets) return; const L = new T.TextureLoader(), set = t => { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); t.anisotropy = 8; return t; };
      L.load(stage.assets + '/real/' + name + '.jpg', t => { t.colorSpace = T.SRGBColorSpace; into.map = set(t); into.color.setScalar(tint); into.needsUpdate = true; }, undefined, () => {});
      L.load(stage.assets + '/real/' + name + '-n.jpg', t => { into.normalMap = set(t); into.normalScale = new T.Vector2(relief, relief); into.needsUpdate = true; }, undefined, () => {}); };
    photo('road-asphalt', [4, 3], tarMat, night ? 4.5 : 6.5, night ? 0.6 : 1.2);
    // pavement each side
    const paving = tex(128, 128, (g, w, h) => { g.fillStyle = '#c9c7c0'; g.fillRect(0, 0, w, h); for (let i = 0; i < 1600; i++) { const v = 180 + Math.floor(r() * 40); g.fillStyle = `rgb(${v},${v},${v - 6})`; g.fillRect(r() * w, r() * h, 2, 2); } g.strokeStyle = 'rgba(90,90,90,.45)'; g.lineWidth = 1; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(0, i * 32); g.lineTo(w, i * 32); g.stroke(); g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, h); g.stroke(); } }, [2, 1]);
    const pave = worn(ground({ map: paving, color: night ? 0x6a6c78 : 0xffffff, roughness: night ? 0.55 : 0.9 }), 'pave');
    strip(HALF, HALF + WALL, 0.01, pave, { per: 5 }); strip(-HALF - WALL, -HALF, 0.01, pave, { per: 5 });
    photo('road-pave', [2, 2], pave, night ? 0.75 : th.dull ? 0.98 : 1.32, 0.8); stage.wetOnes.push([pave, 0.55]); stage.laid = { tar: tarMat, pave, tone: tar }; // the other streets of a free city are laid with the same (city.js)
    // lines: a solid one inside each kerb, and two broken ones marking three lanes
    const paint = worn(new T.MeshStandardMaterial({ color: stage.wet && night ? 0x8d9098 : 0xd9d8d0, roughness: 0.72, metalness: 0, envMapIntensity: 0.4, transparent: true, depthWrite: false, side: T.DoubleSide }), 'paint');
    for (const s of [-1, 1]) { strip(s * (HALF - 1.35), s * (HALF - 1.15), 0.04, paint); strip(s * 2.6, s * 2.78, 0.04, paint, { keep: i => i % 3 === 0 }); }
    // where a real street crosses the course: the wide white bars of a city crosswalk, one set each side of the junction, a little worn
    if (real && real.cross && real.cross.length) { const pos = [], idx = [], wr = []; let k = 0;
      const bars = i => { const a = P[((i % n) + n) % n], lx = a.tx * 3.1, ly = a.ty * 3.1; for (let u = -HALF + 1.7; u < HALF - 2.3; u += 1.45) { const x0 = a.x - a.ty * u, y0 = a.y + a.tx * u, x1 = a.x - a.ty * (u + 0.7), y1 = a.y + a.tx * (u + 0.7); pos.push(x0, y0, 0.045, x1, y1, 0.045, x0 + lx, y0 + ly, 0.045, x1 + lx, y1 + ly, 0.045); wr.push(u, a.s, u + 0.7, a.s, u, a.s + 3.1, u + 0.7, a.s + 3.1); idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); k += 4; } };
      for (const c of real.cross) { bars(c[0] - 2); bars(c[0] + 1); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('wear', new T.Float32BufferAttribute(wr, 2)); g.setIndex(idx); g.computeVertexNormals();
      const m = new T.Mesh(g, paint); m.receiveShadow = true; m.renderOrder = 4; scene.add(m); }
    // kerbs in the city's two colours
    const kA = new T.Color(o.open ? 0xb9b6ae : (th.kerb || [0xc1121f, 0xffffff])[0]), kB = new T.Color(o.open ? 0xaeaba3 : (th.kerb || [0xc1121f, 0xffffff])[1]), kerbMat = worn(ground({ vertexColors: true, roughness: 0.72 }), 'kerb');
    // an everyday street has a lane of parked cars outside the road the game uses, and its kerb beyond that, standing up from the gutter
    if (o.kerbside) { const PK = HALF + 2.3; for (const s of [-1, 1]) { strip(s * (HALF - 0.05), s * PK, 0.021, tarMat, { color: tarAt, per: 12, order: 3 }); strip(s * PK, s * (PK + 0.16), 0.16, kerbMat, { color: () => kA, order: 5 }); strip(s * PK, s * PK, 0.0, new T.MeshStandardMaterial({ color: 0x8f8c85, roughness: 0.95, side: T.DoubleSide }), { z2: 0.16, order: 5 }); strip(s * (PK - 0.34), s * PK, 0.024, ground({ color: 0x97948c }), { order: 4 }); } }
    else for (const s of [-1, 1]) strip(s * (HALF - 0.9), s * HALF, 0.05, kerbMat, { color: i => (Math.floor(i / 2) % 2 ? kA : kB) });
    // the racing line, in arrows: green where it is flat out, through amber to red where a car must brake
    if (guide) { const G = new T.Color(0x29c46a), Am = new T.Color(0xf4b63f), R = new T.Color(0xe5383b); const arrow = tex(64, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(w / 2, 20); g.lineTo(w - 5, 36); g.lineTo(w - 5, 45); g.lineTo(w / 2, 29); g.lineTo(5, 45); g.lineTo(5, 36); g.fill(); });
      strip(-0.34, 0.34, 0.06, new T.MeshBasicMaterial({ map: arrow, vertexColors: true, transparent: true, opacity: stage.wet ? 0.42 : 0.62, depthWrite: false, side: T.DoubleSide }), { per: 2.6, color: i => { const t = clamp((guide[i] - 18) / 45, 0, 1); return t > 0.5 ? Am.clone().lerp(G, (t - 0.5) * 2) : R.clone().lerp(Am, t * 2); }, receive: false }); }

    if (o.open) return {};
    // Barriers down both sides: concrete, with an 8 m board every 8 m in the city's colours, by turns the Future Basics wordmark and the race's
    // name. The picture is drawn in metres (48 m of wall, 1.15 m high), so the letters keep their true shape on the wall.
    const boards = tex(4096, 128, (g, w, h) => { const LONG = 48, HIGH = 1.15, cols = [(th.kerb || [0xc1121f])[0], 0x141416, (th.neon || [0x1d4ed8, 0xf6c343, 0x0b6e4f])[0], 0xffffff, (th.neon || [0x1d4ed8, 0xf6c343, 0x0b6e4f])[1] ?? 0xf6c343, 0x141416]; g.scale(w / LONG, h / HIGH); g.fillStyle = '#b9b7b0'; g.fillRect(0, 0, LONG, HIGH);
      for (let i = 0; i < 6; i++) { const x = i * 8, c = cols[i], light = (c >> 16 & 255) * 0.3 + (c >> 8 & 255) * 0.59 + (c & 255) * 0.11 > 165, ink = light ? '#141416' : '#ffffff'; g.fillStyle = hex(c); g.fillRect(x + 0.14, 0.10, 7.72, 0.80); if (i % 2) { if (window.FBWord) window.FBWord.draw(g, x + 4, 0.50, 6.5, ink); } else { g.save(); g.translate(x + 4, 0.515); g.scale(0.01, 0.01); g.fillStyle = ink; g.font = '700 58px "Space Grotesk",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('C I T Y   C I R C U I T', 0, 0, 700); g.restore(); } }
      g.fillStyle = '#8d8b86'; g.fillRect(0, 0.94, LONG, 0.21); });
    // two of the six boards are adverts (ads.js), drawn in when the shop has answered and their photographs have come; the picture is kept until then
    if (window.FBAds) { const cell = i => [Math.round((i * 8 + 0.14) / 48 * 4096), Math.round(0.10 / 1.15 * 128), Math.round(7.72 / 48 * 4096), Math.round(0.80 / 1.15 * 128), i]; boards.userData.kept = true; window.FBAds.strips(boards.image, [cell(2), cell(4)], 0, last => { boards.needsUpdate = true; if (last) boards.userData.kept = false; }); }
    const wallMat = new T.MeshStandardMaterial({ map: boards, roughness: 0.7, side: T.DoubleSide, emissive: night ? 0xffffff : 0x000000, emissiveMap: night ? boards : null, emissiveIntensity: stage.wet ? 0.1 : night ? 0.22 : 0 }); worn(wallMat, 'wall');
    // the picture runs along the wall (48 m of it, six boards), the right way round from the road on both sides
    for (const s of [-1, 1]) strip(s * (HALF + WALL), s * (HALF + WALL), 0, wallMat, { z2: 1.15, per: 48, along: true, flip: s < 0, order: 0, cast: true });
    { const cap = worn(new T.MeshStandardMaterial({ color: 0xa9a69d, roughness: 0.9, side: T.DoubleSide }), 'pave'); for (const s of [-1, 1]) strip(s * (HALF + WALL), s * (HALF + WALL + 0.34), 1.15, cap, { order: 0 }); }
    // a catch fence above the barrier: posts, and a faint mesh between them
    const posts = []; for (let i = 0; i < n; i += 2) for (const s of [-1, 1]) { const p = P[i]; posts.push([p.x - p.ty * s * (HALF + WALL + 0.1), p.y + p.tx * s * (HALF + WALL + 0.1)]); }
    const pm = new T.InstancedMesh(new T.BoxGeometry(0.12, 0.12, 2.3), new T.MeshStandardMaterial({ color: 0x70757c, roughness: 0.5, metalness: 0.6 }), posts.length), d = new T.Object3D(); posts.forEach(([x, y], i) => { d.position.set(x, y, 2.3); d.updateMatrix(); pm.setMatrixAt(i, d.matrix); }); scene.add(pm);
    const mesh = tex(128, 128, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(200,205,212,.9)'; g.lineWidth = 1.2; for (let i = -128; i < 256; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke(); g.beginPath(); g.moveTo(i + 128, 0); g.lineTo(i, 128); g.stroke(); } }, [1, 4]);
    const fence = new T.MeshBasicMaterial({ map: mesh, transparent: true, opacity: night ? 0.16 : 0.17, depthWrite: false, side: T.DoubleSide });
    for (const s of [-1, 1]) strip(s * (HALF + WALL + 0.1), s * (HALF + WALL + 0.1), 1.15, fence, { z2: 3.4, per: 0.62, order: 12, receive: false });

    // the start: a chequered line. The gantry over it, the stand of people beside it and the rest of what a race has round it are in trackside.js
    const s0 = P[0], chk = new T.Mesh(new T.PlaneGeometry(2.4, HALF * 2 - 1.8), new T.MeshBasicMaterial({ map: tex(32, 128, (g, w, h) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 4; x++) { g.fillStyle = (x + y) % 2 ? '#d9d8d2' : '#17171a'; g.fillRect(x * 8, y * 8, 8, 8); } }), depthWrite: false })); chk.position.set(s0.x, s0.y, 0.07); chk.rotation.z = Math.atan2(s0.ty, s0.tx); chk.renderOrder = 7; scene.add(chk);
    const side = window.FBTrackside && guide && !o.bare ? window.FBTrackside.create(T, stage, track, city, { real, profile: guide, soft: o.soft, at: standSpot(track, real) }) : null;
    return { side };
  }

  // the pictures a run draws for itself and nothing later needs: let go of as it is left, whatever they were drawn on to (dispose, below)
  const drawn = new Set(), mine = c => { drawn.add(c); return c; };
  window.FBLook = { create, hand, mine, drawn, road, LEVELS, STEPS, weigh, standSpot };
})();
