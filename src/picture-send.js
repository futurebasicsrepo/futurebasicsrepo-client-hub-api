// Sending a cover picture at the size it is shown, and not sending it again when the browser already has it.
//
// A site or build cover is stored as it was uploaded (up to 5 MB) and is shown on a tile a few hundred pixels wide. Sent whole it was the
// heaviest thing the hub served (three cover routes: about 150 MB in a week). Two things here:
//
//  - ?w=640 asks for the picture no wider than that, as WebP. Widths snap up to a short list so a picture is only ever made in a few
//    sizes, and each size is made once and kept in memory (a small, bounded cache; a restart only costs the making again).
//  - every answer carries a fingerprint of the stored picture (an ETag). When the browser's copy has aged out it asks with the
//    fingerprint, and an unchanged picture is answered 304, "use what you have", with no bytes. A replaced picture has a new fingerprint.
//
// Who may see a picture is decided by the route before it gets here; this only shapes and sends. Without ?w= the stored picture is sent as
// it is (so a caller that wants the original still gets it), and a picture sharp cannot read is sent as it is too.
import { createHash } from 'node:crypto';
import sharp from 'sharp';

export const WIDTHS = [160, 320, 480, 640, 960, 1280, 1920];
// the width to make for what was asked: the next size up, the largest for anything bigger, 0 (the original) for nothing or nonsense
export function widthFor(q) { const n = Math.round(Number(q)); if (!Number.isFinite(n) || n <= 0) return 0; return WIDTHS.find(w => w >= n) || WIDTHS[WIDTHS.length - 1]; }

const MAX_BYTES = 48 * 1024 * 1024, made = new Map(); let held = 0;
const keep = (key, val) => { made.set(key, val); held += val.body.length; for (const [k, v] of made) { if (held <= MAX_BYTES) break; made.delete(k); held -= v.body.length; } };
export const pictureTag = body => createHash('sha1').update(body).digest('base64url').slice(0, 20);

// the picture no wider than w, as WebP; the picture itself when w is 0, when it is already small enough to gain nothing, or when it cannot be read
export async function fitPicture(pic, w, tag = pictureTag(pic.body)) {
  if (!w) return pic;
  const key = `${tag}-${w}`, had = made.get(key); if (had) { made.delete(key); made.set(key, had); return had; }
  let out;
  try {
    const body = await sharp(pic.body, { animated: false, limitInputPixels: 80_000_000 }).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    out = body.length < pic.body.length ? { type: 'image/webp', body } : { type: pic.type, body: pic.body };
  } catch { out = { type: pic.type, body: pic.body }; }
  keep(key, out); return out;
}

// Send a picture a route has already decided this person may see. maxAge is how long the browser may use its copy without asking.
export async function sendPicture(req, reply, pic, { maxAge = 300 } = {}) {
  const w = widthFor(req.query?.w), src = pictureTag(pic.body), tag = `"${src}${w ? '-' + w : ''}"`;
  reply.header('etag', tag).header('cache-control', `private, max-age=${Math.max(0, Math.round(maxAge))}`);
  if (String(req.headers['if-none-match'] || '').split(',').map(x => x.trim().replace(/^W\//, '')).includes(tag)) return reply.code(304).send();
  const out = await fitPicture(pic, w, src);
  return reply.type(out.type).send(out.body);
}

export const _cache = { size: () => made.size, bytes: () => held, clear: () => { made.clear(); held = 0; } };
