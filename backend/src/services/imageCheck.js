const crypto = require('crypto');
const zlib = require('zlib');

// Some servers don't say whether their model reads images, and a text-only model may
// answer from the prompt alone and invent a course. For those, StudyOS adds an image of
// its own that shows a number, and asks for that number without giving it.
//
// It proves only that this one image was read, not that every photo was read correctly.

const DIGITS = 4;
const SCALE = 16; // pixels for each dot of a digit
const MARGIN = 2; // dots around the number
const GLYPH_WIDTH = 5;
const GLYPH_HEIGHT = 7;

// Each digit as seven rows of five dots.
const GLYPHS = [
  '01110 10001 10011 10101 11001 10001 01110',
  '00100 01100 00100 00100 00100 00100 01110',
  '01110 10001 00001 00110 01000 10000 11111',
  '11111 00010 00100 00010 00001 10001 01110',
  '00010 00110 01010 10010 11111 00010 00010',
  '11111 10000 11110 00001 00001 10001 01110',
  '00110 01000 10000 11110 10001 10001 01110',
  '11111 00001 00010 00100 01000 01000 01000',
  '01110 10001 10001 01110 10001 10001 01110',
  '01110 10001 10001 01111 00001 00010 01100',
].map((glyph) => glyph.split(' '));

function isDark(number, x, y) {
  const column = x - MARGIN;
  const row = GLYPHS[number[Math.floor(column / (GLYPH_WIDTH + 1))]]?.[y - MARGIN];
  return row?.[column % (GLYPH_WIDTH + 1)] === '1';
}

function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(data.length, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return chunk;
}

// Black digits on white, as an 8-bit grayscale PNG.
function drawNumber(number) {
  const columns = number.length * (GLYPH_WIDTH + 1) - 1 + 2 * MARGIN;
  const rows = GLYPH_HEIGHT + 2 * MARGIN;
  const width = columns * SCALE;
  const height = rows * SCALE;

  const pixels = Buffer.alloc((width + 1) * height, 0xff);
  for (let y = 0; y < height; y += 1) {
    const start = y * (width + 1);
    pixels[start] = 0; // this row isn't filtered
    for (let x = 0; x < width; x += 1) {
      if (isDark(number, Math.floor(x / SCALE), Math.floor(y / SCALE))) pixels[start + 1 + x] = 0;
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per pixel, grayscale
  const png = Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(pixels)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return { mimeType: 'image/png', width, height, data: png.toString('base64') };
}

// { image, passes(answer) }. The first digit is never 0, which a model could leave out.
function createImageCheck() {
  const number = String(crypto.randomInt(10 ** (DIGITS - 1), 10 ** DIGITS));
  return {
    image: drawNumber(number),
    passes: (answer) => String(answer ?? '').trim() === number,
  };
}

module.exports = { createImageCheck, drawNumber };
