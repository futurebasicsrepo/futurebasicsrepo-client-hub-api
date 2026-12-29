// Drawings as designers use them: a CAD flat, a spec sheet or an exploded view as a PNG at print size, with no background behind it, ready to
// drop into Illustrator, Photoshop, CLO or a deck. The vector (SVG) of the same drawing stays available beside it.
import sharp from 'sharp';
export const CAD_PX = 3000;
// a drawing's page: the white rectangle some drawings lay down first. Without it the cloth is still filled, and everything round the piece is clear
export const clearPage = svg => String(svg).replace(/^(\s*(?:<\?xml[^>]*>\s*)?<svg\b[^>]*>\s*(?:<title>[^<]*<\/title>\s*)?)<rect\b[^>]*\bfill="#(?:fff|ffffff)"[^>]*\/>/i, '$1');
export async function cadPng(svg, { width = CAD_PX, clear = false } = {}) {
  const src = clear ? clearPage(svg) : String(svg), pic = sharp(Buffer.from(src), { density: 150, limitInputPixels: 200e6 }).resize({ width, height: width, fit: 'inside' });
  return (clear ? pic : pic.flatten({ background: '#ffffff' })).withMetadata({ density: 300 }).png({ compressionLevel: 9 }).toBuffer();
}
// a drawing sent as it was asked for: ?as=png is the picture, anything else the vector
export async function sendDrawing(reply, svg, { name, as = '', clear = false, width } = {}) {
  const png = as === 'png', data = png ? await cadPng(svg, { clear, ...(width ? { width } : {}) }) : svg;
  if (name) reply.header('content-disposition', `attachment; filename="${name}.${png ? 'png' : 'svg'}"`);
  return reply.type(png ? 'image/png' : 'image/svg+xml; charset=utf-8').send(data);
}
