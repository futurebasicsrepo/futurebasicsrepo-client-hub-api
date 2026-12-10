import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { stitchPlan } from '../src/lab-vector.js';
import { embAnswer } from '../src/lab-studio-routes.js';
import { saveEmbroidery, savedEmbroidery, savedFiles, requestOf, fileBase } from '../src/lab-emb-saved.js';

// a stand-in for the two tables the store touches: one graphic, and whatever is kept for it
function fakePool(art) {
  let row = null;
  return {
    get row() { return row; },
    async query(sql, args = []) {
      if (/^select name from lab_art/.test(sql)) return { rows: args[0] === art.id ? [{ name: art.name }] : [] };
      if (/^insert into lab_art_embroidery/.test(sql)) {
        const [art_id, width_in, score, stitches, request, ui_state, answer, preview, dst, exp, saved_by] = args;
        row = { art_id, width_in, score, stitches, request: JSON.parse(request), ui_state: JSON.parse(ui_state), answer: JSON.parse(answer), preview, dst, exp, zip: null, saved_by, saved_at: new Date('2026-12-09T12:00:00Z') };
        return { rows: [{ saved_at: row.saved_at }] };
      }
      if (/^select width_in, score, stitches, request, ui_state, answer, preview, saved_at from lab_art_embroidery/.test(sql)) return { rows: row && args[0] === art.id ? [row] : [] };
      if (/from lab_art_embroidery e join lab_art a/.test(sql)) return { rows: row && args[0] === art.id ? [{ name: art.name, png: /a\.png/.test(sql) ? art.png : null, answer: row.answer, preview: row.preview, dst: row.dst, exp: row.exp, zip: row.zip, saved_at: row.saved_at }] : [] };
      if (/^update lab_art_embroidery set zip/.test(sql)) { row.zip = args[1]; return { rowCount: 1 }; }
      throw new Error('unexpected query: ' + sql.slice(0, 60));
    }
  };
}

test('a graphic keeps its embroidery: the answer without its pictures, the sew-out, the stitch files; it comes back whole and its files are the same each time', async () => {
  const png = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><circle cx="300" cy="300" r="260" fill="#2c4a7a"/><circle cx="300" cy="300" r="150" fill="#efe8d6"/></svg>')).png().toBuffer();
  const art = { id: '11111111-1111-4111-8111-111111111111', name: 'Kept Badge!', png }, pool = fakePool(art);
  const b = { image: 'data:…', name: 'x', widthIn: 3, fabric: 'twill', rowMm: 0.45, saveArt: art.id, uiState: { w: '3' }, photoCheck: true, sizeFree: true, tune: true, format: 'dst' };
  assert.deepEqual(requestOf(b), { widthIn: 3, fabric: 'twill', rowMm: 0.45 }, 'what it was digitized with: no picture, no one-off flags');
  assert.equal(fileBase('Kept Badge!'), 'kept-badge'); assert.equal(fileBase(''), 'graphic');
  const p = await stitchPlan(png, { widthIn: 3, rowMm: .45 }), { previewJpeg, ...out } = await embAnswer(p, png, 3, b, {});
  const kept = await saveEmbroidery(pool, { artId: art.id, userId: null, plan: p, answer: out, previewJpeg, request: requestOf(b), uiState: b.uiState });
  assert.ok(kept.savedAt); assert.equal(pool.row.score, out.review.score); assert.equal(pool.row.stitches, out.stitches); assert.equal(Number(pool.row.width_in), 3);
  assert.ok(!('preview' in pool.row.answer) && !('onGarment' in pool.row.answer) && pool.row.answer.frames && pool.row.answer.review, 'the answer is kept without its pictures');
  assert.equal(await saveEmbroidery(pool, { artId: '22222222-2222-4222-8222-222222222222', plan: p, answer: out, previewJpeg }), null, 'a graphic that is not there keeps nothing');
  const back = await savedEmbroidery(pool, art.id);
  assert.equal(back.stitches, out.stitches); assert.deepEqual(back.review, out.review); assert.match(back.preview, /^data:image\/jpeg;base64,/); assert.deepEqual(back.saved.uiState, { w: '3' }); assert.deepEqual(back.saved.request, { widthIn: 3, fabric: 'twill', rowMm: 0.45 });
  const one = await savedFiles(pool, art.id, ['dst', 'exp', 'jpg']), two = await savedFiles(pool, art.id, ['dst']);
  assert.equal(one.files.dst.name, 'kept-badge.dst'); assert.equal(one.files.dst.data.toString('latin1', 0, 3), 'LA:'); assert.ok(one.files.dst.data.equals(two.files.dst.data), 'the same .dst every time');
  assert.equal(one.files.exp.name, 'kept-badge.exp'); assert.equal(one.files.jpg.name, 'kept-badge-sew-out.jpg'); assert.equal(one.score, out.review.score);
  // the package: built once, kept, the same bytes after
  const z1 = await savedFiles(pool, art.id, ['zip']), z2 = await savedFiles(pool, art.id, ['zip']);
  assert.equal(z1.files.zip.name, 'kept-badge-embroidery.zip'); assert.equal(z1.files.zip.data.readUInt32LE(0), 0x04034b50); assert.ok(z1.files.zip.data.equals(z2.files.zip.data));
  const text = z1.files.zip.data.toString('latin1'); for (const n of ['kept-badge.png', 'kept-badge-sew-out.jpg', 'kept-badge.dst', 'kept-badge.exp', 'kept-badge-threads.txt']) assert.ok(text.includes(`kept-badge-embroidery/${n}`), n);
  assert.ok(text.includes('Threads, in sewing order:') && text.includes('Review: ' + out.review.score + ' out of 100'));
  assert.equal(await savedFiles(pool, '22222222-2222-4222-8222-222222222222', ['dst']), null);
});
