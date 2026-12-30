const zlib = require('zlib');
const { createImageCheck, drawNumber } = require('../services/imageCheck');
const { describeImage } = require('../lib/images');

// The drawing as text, one character for each dot of a digit.
function dots({ width, height, data }) {
  const png = Buffer.from(data, 'base64');
  const start = png.indexOf('IDAT') + 4;
  const pixels = zlib.inflateSync(png.subarray(start, start + png.readUInt32BE(start - 8)));
  const rows = [];
  for (let y = 8; y < height; y += 16) {
    let row = '';
    for (let x = 8; x < width; x += 16) row += pixels[y * (width + 1) + 1 + x] === 0 ? '#' : ' ';
    rows.push(row.trimEnd());
  }
  return rows;
}

it('draws the number as a PNG', () => {
  const image = drawNumber('42');
  expect(describeImage(Buffer.from(image.data, 'base64'))).toEqual({
    mimeType: 'image/png',
    width: image.width,
    height: image.height,
  });
  expect(dots(image)).toEqual([
    '',
    '',
    '     #   ###',
    '    ##  #   #',
    '   # #      #',
    '  #  #    ##',
    '  #####  #',
    '     #  #',
    '     #  #####',
    '',
    '',
  ]);
});

it('uses a new four-digit number each time, and accepts only that one', () => {
  const checks = Array.from({ length: 20 }, createImageCheck);
  const passing = checks.map((check) => {
    const numbers = Array.from({ length: 9000 }, (_, i) => String(1000 + i));
    return numbers.filter((n) => check.passes(n));
  });
  expect(passing.every((numbers) => numbers.length === 1)).toBe(true);
  expect(new Set(passing.flat()).size).toBeGreaterThan(10);
});
