/* City Circuit: pictures a phone can hold (docs/race.md).
 *
 * A JPEG is small on its way here, and then takes four bytes for every dot of it on the graphics chip: the ground of one city, 31 MB. The same picture
 * in the form the chip reads directly (KTX2, made by scripts/race/ktx/encode.mjs) stays small there too, so it can be shown at its full size. What is
 * sent is one form that each device turns into its own, in a worker, by three.js's KTX2Loader. If that does not come, the JPEG is used as before.
 *
 *   FBPictures.ready(renderer, assets)                       once the picture is about to be drawn
 *   FBPictures.colour(url) → Promise of a texture, or null   real/<name>.ktx2, upside down already, its colours marked as such
 *   FBPictures.model(gltfLoader, url) → Promise of a model whose own pictures are in this form (walk-<who>, crew-<who>, street), or null
 */
(function () {
  'use strict';
  let renderer = null, assets = '', coming = null, busy = 0, rest = 0;
  // the workers that unpack them hold some memory of their own, so there are two, and they are let go when nothing has been asked for in a while
  const loader = () => (coming ||= import(assets + '/vendor/three/examples/jsm/loaders/KTX2Loader.js').then(m => new m.KTX2Loader().setTranscoderPath(assets + '/vendor/three/examples/jsm/libs/basis/').setWorkerLimit(2).detectSupport(renderer)).catch(() => { coming = null; return null; }));
  const during = async job => { busy++; clearTimeout(rest); try { const k = renderer ? await loader() : null; return k ? await job(k) : null; } catch { return null; } finally { if (!--busy) rest = setTimeout(() => { const was = coming; coming = null; if (was) was.then(k => k && k.dispose()); }, 12000); } };
  window.FBPictures = {
    ready(r, base) { renderer = r; assets = base; },
    colour: url => during(k => k.loadAsync(url)),
    model: (gl, who) => during(async k => { gl.setKTX2Loader(k); return gl.loadAsync(who); }) };
})();
