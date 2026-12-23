// Cover pictures at the size they are shown, and not sent twice (src/picture-send.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { WIDTHS, widthFor, fitPicture, sendPicture, pictureTag, _cache } from '../src/picture-send.js';

// a busy 2400 x 1500 picture (noise does not compress, like a screenshot of a real site)
const big = async () => ({ type: 'image/jpeg', body: await sharp({ create: { width: 2400, height: 1500, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 60 } } }).jpeg({ quality: 90 }).toBuffer() });
const fakeReply = () => { const r = { headers: {}, status: 200, sent: undefined, header(k, v) { r.headers[k] = v; return r; }, code(c) { r.status = c; return r; }, type(t) { r.headers['content-type'] = t; return r; }, send(b) { r.sent = b ?? null; return r; } }; return r; };

test('a width asked for snaps up to a short list; nothing or nonsense means the original', () => {
  assert.equal(widthFor('640'), 640); assert.equal(widthFor(600), 640); assert.equal(widthFor(1), 160); assert.equal(widthFor(99999), WIDTHS.at(-1));
  for (const q of [undefined, '', '0', '-5', 'abc', NaN]) assert.equal(widthFor(q), 0);
});

test('a big cover is made no wider than asked, as WebP, and far smaller', async () => {
  _cache.clear(); const pic = await big(), out = await fitPicture(pic, 640), meta = await sharp(out.body).metadata();
  assert.equal(out.type, 'image/webp'); assert.equal(meta.width, 640); assert.equal(meta.height, 400);
  assert.ok(out.body.length < pic.body.length / 4, `${out.body.length} against ${pic.body.length}`);
  assert.equal(await fitPicture(pic, 640), out); // made once, then kept
  assert.equal(_cache.size(), 1);
});

test('a picture already small enough, or one that cannot be read, is sent as it is', async () => {
  _cache.clear();
  const small = { type: 'image/png', body: await sharp({ create: { width: 40, height: 30, channels: 3, background: '#39f58a' } }).png().toBuffer() };
  const out = await fitPicture(small, 1920); assert.ok(out.body.length <= small.body.length);
  if (out.type === 'image/webp') assert.equal((await sharp(out.body).metadata()).width, 40); // never enlarged
  const junk = { type: 'image/png', body: Buffer.from('not a picture at all, just words that are long enough to be sent') };
  assert.deepEqual(await fitPicture(junk, 640), junk);
  assert.equal(await fitPicture(small, 0), small); // no width asked: the original
});

test('an answer carries the picture\'s fingerprint, and a browser that has it is told to use what it has', async () => {
  _cache.clear(); const pic = await big();
  const first = fakeReply(); await sendPicture({ query: { w: '600' }, headers: {} }, first, pic, { maxAge: 300 });
  assert.equal(first.status, 200); assert.equal(first.headers['content-type'], 'image/webp'); assert.equal(first.headers['cache-control'], 'private, max-age=300');
  assert.equal(first.headers.etag, `"${pictureTag(pic.body)}-640"`);
  const again = fakeReply(); await sendPicture({ query: { w: '640' }, headers: { 'if-none-match': first.headers.etag } }, again, pic, { maxAge: 300 });
  assert.equal(again.status, 304); assert.equal(again.sent, null);
  // another size, or a replaced picture, is a different fingerprint and is sent
  const other = fakeReply(); await sendPicture({ query: { w: '320' }, headers: { 'if-none-match': first.headers.etag } }, other, pic);
  assert.equal(other.status, 200); assert.notEqual(other.headers.etag, first.headers.etag);
  const changed = { type: 'image/jpeg', body: Buffer.concat([pic.body, Buffer.from([0])]) }, c = fakeReply(); await sendPicture({ query: { w: '640' }, headers: { 'if-none-match': first.headers.etag } }, c, changed);
  assert.equal(c.status, 200);
  // no width: the stored picture, still with a fingerprint
  const whole = fakeReply(); await sendPicture({ query: {}, headers: {} }, whole, pic, { maxAge: 60 });
  assert.equal(whole.sent, pic.body); assert.equal(whole.headers['content-type'], 'image/jpeg'); assert.equal(whole.headers.etag, `"${pictureTag(pic.body)}"`); assert.equal(whole.headers['cache-control'], 'private, max-age=60');
});
