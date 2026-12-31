// A person's model made small: node crew-pack.mjs <raw.glb> <out.glb>…      needs @gltf-transform/{core,extensions,functions} and sharp
// Doubles out, positions and weights packed tightly, and of each face shape only the points it moves. Its small pictures are made smaller; the big ones
// are turned into what a graphics chip keeps by scripts/race/ktx/encode.mjs.
import { createRequire } from 'node:module';
const need = createRequire(process.env.MODULES ? process.env.MODULES + '/' : import.meta.url), sharp = createRequire(import.meta.url)('sharp'), { NodeIO } = need('@gltf-transform/core'), { ALL_EXTENSIONS } = need('@gltf-transform/extensions'), { dedup, prune, weld, quantize, sparse } = need('@gltf-transform/functions');
const SIZE = { teeth: 128, lashes: 256, eyelashes: 256 }, list = process.argv.slice(2);
for (let i = 0; i < list.length; i += 2) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(list[i]);
  for (const t of doc.getRoot().listTextures()) { const name = t.getName(), k = Object.keys(SIZE).find(k => name.startsWith(k)), clear = (await sharp(t.getImage()).metadata()).hasAlpha && !(await sharp(t.getImage()).stats()).isOpaque; let s = sharp(t.getImage()); if (k) s = s.resize(SIZE[k], SIZE[k], { fit: 'fill' });
    if (clear) t.setImage(await s.png({ compressionLevel: 9 }).toBuffer()).setMimeType('image/png'); else t.setImage(await s.removeAlpha().jpeg({ quality: name.startsWith('face') ? 92 : 84, mozjpeg: true }).toBuffer()).setMimeType('image/jpeg'); }
  for (const a of doc.getRoot().listAccessors()) a.setSparse(false); // until everything is packed
  // a shape is where it moves a point to; which way the skin then faces matters only where it moves. (three.js wants every part of one mesh to have the same shapes)
  await doc.transform(dedup(), prune({ keepAttributes: true }), weld(), quantize({ quantizeWeight: 8 }));
  if (!process.env.WHOLE) await doc.transform(sparse({ ratio: 0.5 }));
  const out = await io.writeBinary(doc); (await import('node:fs')).writeFileSync(list[i + 1], out); console.log(list[i + 1].split('/').pop(), Math.round(out.length / 1024) + ' KB', 'tris', doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + p.getIndices().getCount() / 3, 0), 0));
}
