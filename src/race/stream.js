/* City Circuit: streaming. Only what is near the player is drawn, and only that is held on the graphics chip.
 *
 * A city built whole costs its whole self on every frame and in memory, however little of it is in view. So every thing in the scene is
 * weighed by how large it is on the screen:
 *
 *   - A thing smaller than a few pixels across is not drawn (it is "cold"). It comes back before it is large enough to be seen arrive, and a
 *     thing is only let go a little farther out than it came in, so nothing flickers at the edge. Nothing within 90 m is ever left out.
 *   - When everything that uses a shape or a picture loaded from a file has been cold for ten seconds, it is taken off the graphics chip.
 *     The page still has it, so it goes back by itself the moment one of them is drawn again, a few megabytes a frame at most.
 *   - A place can be built only when the player comes near and taken apart when they leave (zone): what a city gains from then on
 *     costs nothing until it is reached.
 *   - On a phone there is a budget for what is held. Over it, the draw distance is drawn in a little; under it, let out again.
 *
 * What is left alone: anything large (it is seen from anywhere), the sky, sprites and points, whatever the game marks userData.always, and
 * instanced things that are moved about (crowds, traffic, parked cars: they look after themselves).
 *
 * The game's own `visible` is not touched: a cold thing is taken off every layer, and put back on the ones it had.
 *
 *   FBStream.create({ scene, px, least, budget, night }) → { take(scene), settle(eye, f), tick(eye, now, f), zone(z), stats, dispose() }
 *   FBStream.reach(r, f, px, least) → how far away a thing of radius r metres is still worth drawing
 *   FBStream.step(hot, d, far)      → whether it is drawn, given whether it was
 */
(() => {
  const MAPS = ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'normalMap', 'bumpMap', 'aoMap', 'lightMap', 'specularMap', 'clearcoatNormalMap'];
  const SLACK = 1.15; // let go this much farther out than it came in
  const TALL = 90; // a thing with a lighter stand-in is drawn whole while it is at least this many pixels tall
  const reach = (r, f, px = 4, least = 90) => Math.max(least, r * f / px);
  const step = (hot, d, far) => (hot ? d <= far * SLACK : d < far);
  // is the page's own copy of a picture still there, to send again?
  const back = t => { const i = t && t.image; if (!i) return false; if (t.userData && t.userData.spared) return true; /* pictures.js: sent from its small copy, and the whole one follows */ if (t.isCompressedTexture) return Boolean(t.mipmaps && t.mipmaps[0] && t.mipmaps[0].data); if (i.getContext) return i.width * i.height > 1; if (i.data) return true; if (typeof i.close === 'function') return i.width > 0; return i.complete !== false && (i.naturalWidth || i.width || 0) > 0; };
  const picBytes = t => { const i = t.image || {}, w = i.width || i.naturalWidth || 0, h = i.height || i.naturalHeight || 0; return Math.round(w * h * (t.isCompressedTexture ? 1 : 4) * 1.33); };
  const geoBytes = g => { let n = 0; for (const a of [...Object.values(g.attributes || {}), g.index]) { const arr = a && (a.data || a).array; if (arr) n += arr.byteLength; } return n; };
  const pictures = x => { const out = new Set(); for (const m of [].concat(x.material || [])) { if (!m) continue; for (const k of MAPS) if (m[k] && m[k].isTexture) out.add(m[k]); for (const u of Object.values(m.uniforms || {})) if (u && u.value && u.value.isTexture) out.add(u.value); } return out; };

  function create(o = {}) {
    const recs = [], things = new Map(), zones = [], scene = o.scene || null;
    const px = o.px || 4, least = o.least || 90, big = o.big || 40, per = o.per || 400, wait = o.wait ?? 10000, warmMax = o.warm || 3e6, budget = o.budget || 0, glowK = o.night ? 3 : 1.5;
    const S = { things: 0, cold: 0, light: 0, held: 0, away: 0, sent: 0, taken: 0, scale: 1, zones: 0, zonesIn: 0, on: o.on !== false };
    let f = o.f || 1150, cursor = -1, swept = 0, took = 0, dead = false;

    const entry = (x, kind) => { let e = things.get(x); if (!e) { e = { x, kind, hot: 0, users: 0, free: true, gone: false, at: 0, bytes: kind === 'g' ? geoBytes(x) : picBytes(x) }; things.set(x, e); } return e; };
    // a thing, measured: null if it is not one to stream
    const measure = x => {
      const g = x.geometry; if (!g || !g.attributes || !g.attributes.position || (x.userData && (x.userData.always || x.userData.standIn))) return null;
      const mats = [].concat(x.material || []); if (!mats.length || mats.some(m => !m || m.depthTest === false)) return null;
      if (x.frustumCulled === false && !x.isSkinnedMesh) return null; // the sky, and what the game says is always in view
      let bs; if (x.isInstancedMesh) { if (!x.count) return null; x.computeBoundingSphere(); bs = x.boundingSphere; } else { if (!g.boundingSphere) g.computeBoundingSphere(); bs = g.boundingSphere; }
      if (!bs || !(bs.radius > 0) || !Number.isFinite(bs.radius)) return null;
      if (x.updateWorldMatrix) x.updateWorldMatrix(true, false); const e = x.matrixWorld.elements, s = Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
      let r = bs.radius * s; if (x.isSkinnedMesh) r = Math.max(r, 1.1); /* a figure is as big as a person whatever pose it was measured in */ if (!(r > 0) || r > big) return null;
      const glow = mats.some(m => m.isMeshBasicMaterial || m.blending === 2 || (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) * (m.emissiveIntensity ?? 1) > 0.6)); // a light or a lit sign is seen from farther than its size
      return { o: x, c: [bs.center.x, bs.center.y, bs.center.z], r, glow, hot: true, near: true, shown: true, low: (x.userData && x.userData.far) || null, tall: (x.userData && x.userData.tall) || 1.8, mask: x.layers.mask, iv: x.isInstancedMesh && x.instanceMatrix ? x.instanceMatrix.version : -1, res: [], off: false };
    };
    // Which of a thing's two forms is on the layers it had: the thing itself while it is near, or its lighter stand-in (userData.far) while it is small.
    const show = r => { const own = r.hot && (r.near || !r.low), o = r.o; if (own && !r.shown) { o.layers.mask |= r.mask; r.shown = true; } else if (!own && r.shown) { r.mask = o.layers.mask; o.layers.mask = 0; r.shown = false; } if (r.low) r.low.layers.mask = r.hot && !r.near ? (r.mask || 1) : 0; };
    const heat = r => { if (r.hot) return 0; r.hot = true; show(r); S.cold--; let n = 0; for (const e of r.res) if (e.hot++ === 0 && e.gone) { e.gone = false; n += e.bytes; S.away -= e.bytes; S.held += e.bytes; S.sent += e.bytes; if (e.kind === 't' && e.x.userData && e.x.userData.spared && window.FBPictures && window.FBPictures.restore) window.FBPictures.restore(e.x); /* the whole picture is on its way before the thing is large enough to tell */ } return n; };
    const cool = (r, now) => { if (!r.hot) return; r.hot = false; show(r); S.cold++; for (const e of r.res) if (--e.hot === 0) e.at = now; };
    const let_ = r => { r.off = true; if (!r.near) { r.near = true; S.light--; } if (r.hot) show(r); else heat(r); }; // no longer streamed: it is drawn as the game says
    const far = r => reach(r.r, f, px * S.scale, least) * (r.glow ? glowK : 1);
    const gap = (r, eye) => { const e = r.o.matrixWorld.elements, c = r.c, x = e[0] * c[0] + e[4] * c[1] + e[8] * c[2] + e[12], y = e[1] * c[0] + e[5] * c[1] + e[9] * c[2] + e[13], z = e[2] * c[0] + e[6] * c[1] + e[10] * c[2] + e[14]; return Math.max(0, Math.hypot(x - eye.x, y - eye.y, z - eye.z) - r.r); };
    const weigh = (r, eye, now, room) => { if (r.off) return 0; const x = r.o; if (r.iv >= 0 && x.instanceMatrix.version !== r.iv) { let_(r); return 0; } const d = gap(r, eye), hot = step(r.hot, d, far(r)); let n = 0; if (hot !== r.hot) { if (!hot) cool(r, now); else if (room > 0) n = heat(r) || 1; /* else next time round: too much to send in one frame */ }
      if (r.low && r.hot) { const near = step(r.near, d, f * r.tall / TALL); if (near !== r.near) { r.near = near; S.light += near ? -1 : 1; show(r); } } return n; };
    // what has had nobody near it for a while leaves the graphics chip, if the page can send it again
    const sweep = now => { let n = 0; for (const e of things.values()) { if (n > 24) break; if (!e.free || e.gone || e.hot > 0 || !e.users || now - e.at < wait) continue; if (e.kind === 't' && !back(e.x)) continue; try { e.x.dispose(); } catch { continue; } e.gone = true; S.away += e.bytes; S.held -= e.bytes; S.taken += e.bytes; n++; }
      if (budget) S.scale = S.held > budget ? Math.min(2, S.scale + 0.05) : Math.max(1, S.scale - 0.02); };
    const forget = top => { const gone = new Set(); top.traverse(x => gone.add(x)); for (let i = recs.length - 1; i >= 0; i--) { const r = recs[i]; if (!gone.has(r.o)) continue; if (!r.hot) S.cold--; else for (const e of r.res) e.hot--; if (!r.near) S.light--; r.hot = r.near = true; show(r); for (const e of r.res) e.users--; recs.splice(i, 1); S.things--; } };
    const zoneOut = z => { const got = z.got; z.got = null; z.state = 'out'; S.zonesIn--; if (!got) return; for (const x of got.add || []) { forget(x); if (x.parent) x.parent.remove(x); x.traverse(y => { if (y.geometry) { const e = things.get(y.geometry); if (!e || e.users <= 0) { y.geometry.dispose(); things.delete(y.geometry); } } for (const m of [].concat(y.material || [])) { if (!m) continue; for (const t of pictures(y)) { const e = things.get(t); if ((!e || e.users <= 0) && !(t.userData && t.userData.kept)) { const c = t.image; t.dispose(); if (c && c.getContext && !c.isConnected) c.width = c.height = 0; things.delete(t); } } m.dispose(); } }); } if (got.drop) { try { got.drop(); } catch { /* it is gone all the same */ } } };
    const zonesTick = (eye, now) => { for (const z of zones) { const d = Math.hypot(eye.x - z.at[0], eye.y - z.at[1]); if (z.state === 'out' && d < z.reach && now - (z.failed || -1e9) > 15000) { z.state = 'coming'; Promise.resolve().then(() => z.make()).then(got => { if (dead || z.state !== 'coming') return; z.got = got || {}; for (const x of z.got.add || []) if (scene && !x.parent) scene.add(x); z.state = 'in'; S.zonesIn++; if (scene) api.take(scene); }, () => { z.state = 'out'; z.failed = now; }); } else if (z.state === 'in' && d > z.reach * 1.25) zoneOut(z); } };

    const api = {
      stats: S,
      // Everything in the scene that can be streamed is taken in hand. Shapes and pictures that something else also uses stay where they are.
      take(sc) { const have = new Set(recs.map(r => r.o)), fresh = []; sc.traverse(x => { if (x.isMesh && !have.has(x)) { const r = measure(x); if (r) fresh.push(r); } }); const mine = new Set(fresh.map(r => r.o)); for (const x of have) mine.add(x);
        sc.traverse(x => { if (mine.has(x) || (x.userData && x.userData.standIn)) return; if (x.geometry && x.isObject3D) entry(x.geometry, 'g').free = false; for (const t of pictures(x)) entry(t, 't').free = false; }); for (const k of ['environment', 'background']) if (sc[k] && sc[k].isTexture) entry(sc[k], 't').free = false;
        for (const r of fresh) { const es = [entry(r.o.geometry, 'g'), ...[...pictures(r.o)].map(t => entry(t, 't'))]; for (const e of es) { if (!e.users && !e.gone && e.free) S.held += e.bytes; e.users++; e.hot++; } r.res = es; recs.push(r); } S.things = recs.length; return fresh.length; },
      // everything weighed at once, from where the run begins or where the camera has cut to: nothing is sent to the chip that is not near
      settle(eye, fNow) { if (fNow > 0) f = fNow; if (!S.on) return; const now = typeof performance !== 'undefined' ? performance.now() : 0; for (const r of recs) weigh(r, eye, now, Infinity); api.eye = { x: eye.x, y: eye.y, z: eye.z }; },
      // a few hundred things weighed each frame, so each is looked at several times a second
      tick(eye, now, fNow) { if (fNow > 0) f = fNow; if (dead || !S.on) return; const was = api.eye; if (was && Math.hypot(eye.x - was.x, eye.y - was.y, eye.z - was.z) > 60) api.settle(eye); /* the camera has cut to somewhere else */ else { let room = warmMax; for (let k = Math.min(per, recs.length); k > 0; k--) { cursor = (cursor + 1) % recs.length; room -= weigh(recs[cursor], eye, now, room); } api.eye = { x: eye.x, y: eye.y, z: eye.z }; }
        if (now - swept > 1000) { swept = now; sweep(now); zonesTick(eye, now); if (scene && now - took > 2500) { took = now; api.take(scene); /* what has been added since: people arrive after the run has begun */ } } },
      // A place that is built when the player is within `reach` of it, and taken apart when they have left. make() → { add: [objects], drop() }
      zone(z) { const k = { name: z.name || 'zone', at: z.at, reach: z.reach || 200, make: z.make, state: 'out', got: null }; zones.push(k); S.zones = zones.length; return k; },
      set on(v) { S.on = Boolean(v); if (!S.on) for (const r of recs) { if (!r.near) { r.near = true; S.light--; } if (r.hot) show(r); else heat(r); } }, get on() { return S.on; },
      cold() { return recs.filter(r => !r.hot && !r.off).map(r => r.o); },
      dispose() { dead = true; for (const r of recs) { r.hot = r.near = true; show(r); } for (const z of zones) if (z.state === 'in') zoneOut(z); recs.length = 0; things.clear(); zones.length = 0; } };
    return api;
  }
  window.FBStream = { create, reach, step, back, SLACK, TALL };
})();
