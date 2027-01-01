/* City Circuit: pictures a phone can hold (docs/race.md).
 *
 * A JPEG is small on its way here, and then takes four bytes for every dot of it on the graphics chip: the ground of one city, 31 MB. The same picture
 * in the form the chip reads directly (KTX2, made by scripts/race/ktx/encode.mjs) stays small there too, so it can be shown at its full size. What is
 * sent is one form that each device turns into its own, in a worker, by three.js's KTX2Loader. If that does not come, the JPEG is used as before.
 *
 *   FBPictures.ready(renderer, assets)                       once the picture is about to be drawn
 *   FBPictures.colour(url) → Promise of a texture, or null   real/<name>.ktx2, upside down already, its colours marked as such
 *   FBPictures.model(gltfLoader, url) → Promise of a model whose own pictures are in this form (walk-<who>, crew-<who>, street), or null
 *
 * One copy, not two. A phone counts the copy of a picture on its graphics chip and the copy in the page that it was sent from. So once the chip has one
 * of these, the page's copy can be let go (spare), all but its smallest sizes: a picture of 64 dots, a few kilobytes. If the chip's copy is lost (the
 * next run, or a place left and come back to: stream.js), it is sent from that small one, which is never black and is not told apart on something far
 * off, and the whole picture is fetched again from the browser's own store and sent in its place (restore).
 *
 *   FBPictures.spare(texture) → bytes let go (0 if it is not one of these, or has no smaller sizes)
 *   FBPictures.restore(texture) → Promise of true once the whole picture is back in the page
 *   FBPictures.owns(texture), FBPictures.SMALL
 *
 * Only a picture that lives for one run is let go like this. One that a module keeps for later runs (colour(url, { lasting: true }), model(..., { lasting: true }))
 * keeps its page copy: the next run draws on a new canvas and has to send it again.
 */
(function () {
  'use strict';
  let renderer = null, assets = '', coming = null, busy = 0, rest = 0;
  const SMALL = 64, from = new WeakMap(), glbs = new Map(); // from: texture → where it came from ({ url }, or { glb, i: which of that model's pictures })
  const whole = src => { if (src.url) return during(k => k.loadAsync(src.url)); let p = glbs.get(src.glb); if (!p) { p = window.FBPictures.again(src.glb); glbs.set(src.glb, p); p.finally(() => setTimeout(() => glbs.delete(src.glb), 2000)); /* a model's pictures come back together: it is read once */ } return p.then(list => (list ? list[src.i] : null)); };
  const note = (gltf, glb) => { if (!gltf || !gltf.parser || !gltf.parser.associations) return gltf; for (const [x, a] of gltf.parser.associations) if (x && x.isCompressedTexture && a && a.textures != null && !from.has(x)) from.set(x, { glb, i: a.textures }); return gltf; };
  // the workers that unpack them hold some memory of their own, so there are two, and they are let go when nothing has been asked for in a while
  const loader = () => (coming ||= import(assets + '/vendor/three/examples/jsm/loaders/KTX2Loader.js').then(m => new m.KTX2Loader().setTranscoderPath(assets + '/vendor/three/examples/jsm/libs/basis/').setWorkerLimit(2).detectSupport(renderer)).catch(() => { coming = null; return null; }));
  const during = async job => { busy++; clearTimeout(rest); try { const k = renderer ? await loader() : null; return k ? await job(k) : null; } catch { return null; } finally { if (!--busy) { rest = setTimeout(() => { const was = coming; coming = null; if (was) was.then(k => k && k.dispose()); }, 12000); if (rest && rest.unref) rest.unref(); } } };
  window.FBPictures = {
    ready(r, base, k) { renderer = r; assets = base; if (k) coming = Promise.resolve(k); /* k: a loader already made (the tests) */ },
    // o.lasting: the caller keeps it for later runs too. Such a picture keeps its page copy, because the next run has to send it again.
    colour: (url, o) => during(k => k.loadAsync(url)).then(t => { if (t && t.isCompressedTexture && !(o && o.lasting)) from.set(t, { url }); return t; }),
    model: (gl, who, o) => during(async k => { gl.setKTX2Loader(k); const g = await gl.loadAsync(who); if (o && o.lasting) return g; if (!window.FBPictures.loaders.has(who)) window.FBPictures.loaders.set(who, gl); return note(g, who); }),
    loaders: new Map(), // model → the loader that read it, to read it again
    // a model's pictures read again, in the order the model lists them (its shapes are not kept)
    again: glb => during(async k => { const gl = window.FBPictures.loaders.get(glb); if (!gl) return null; gl.setKTX2Loader(k); const g = await gl.loadAsync(glb), list = []; for (const [x, a] of g.parser.associations) if (x && x.isCompressedTexture && a && a.textures != null && !list[a.textures]) list[a.textures] = x; g.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); }); return list; }),
    SMALL, owns: t => from.has(t),
    spare(t) { const m = t && t.mipmaps; if (!from.has(t) || t.userData.spared || t.userData.coming || !m || m.length < 2 || !m[0].data) return 0; const k = m.findIndex(x => Math.max(x.width, x.height) <= SMALL); if (k < 1) return 0; let n = 0; for (let i = 0; i < k; i++) n += m[i].data.byteLength;
      t.userData.spared = { w: t.image.width, h: t.image.height }; t.mipmaps = m.slice(k); t.image.width = m[k].width; t.image.height = m[k].height;
      t.onUpdate = () => { if (t.userData.spared) window.FBPictures.restore(t).then(ok => { if (ok) t.dispose(); /* it was sent from the small one: the whole picture takes its place at the next frame */ }); }; return n; },
    restore(t) { const was = t && t.userData.spared; if (!was) return Promise.resolve(true); return (t.userData.coming ||= whole(from.get(t)).then(x => { t.userData.coming = null; if (!x || !x.mipmaps || !x.mipmaps.length || !x.mipmaps[0].data || !t.userData.spared) return false; t.mipmaps = x.mipmaps; t.image.width = was.w; t.image.height = was.h; t.userData.spared = null; return true; }, () => { t.userData.coming = null; return false; })); } };
})();
