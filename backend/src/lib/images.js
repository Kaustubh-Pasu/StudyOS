// Recognizes the image types StudyOS accepts from their contents, because a file name or
// a type sent by the browser can be wrong. Pure: works on bytes in memory.

const startsWith = (bytes, signature, at = 0) =>
  bytes.subarray(at, at + signature.length).equals(Buffer.from(signature, 'latin1'));

// Chunk IHDR always comes first and holds the size.
function pngSize(bytes) {
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

// The size is in a "start of frame" segment, after any number of others.
function jpegSize(bytes) {
  const isStartOfFrame = (marker) =>
    marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
  let at = 2;
  while (bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    if (marker === 0xff) at += 1; // padding between segments
    else if (isStartOfFrame(marker)) {
      return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
    } else at += 2 + bytes.readUInt16BE(at + 2);
  }
  return null;
}

// Three layouts, named by the first chunk: lossy, lossless and extended.
function webpSize(bytes) {
  const layout = bytes.toString('latin1', 12, 16);
  if (layout === 'VP8 ') {
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  }
  if (layout === 'VP8L') {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (layout === 'VP8X') {
    return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  }
  return null;
}

const TYPES = [
  {
    mimeType: 'image/png',
    matches: (b) => startsWith(b, '\x89PNG\r\n\x1a\n') && startsWith(b, 'IHDR', 12),
    size: pngSize,
  },
  { mimeType: 'image/jpeg', matches: (b) => startsWith(b, '\xff\xd8\xff'), size: jpegSize },
  {
    mimeType: 'image/webp',
    matches: (b) => startsWith(b, 'RIFF') && startsWith(b, 'WEBP', 8),
    size: webpSize,
  },
];

// { mimeType, width, height }, or null when the bytes aren't a usable image.
function describeImage(bytes) {
  const type = TYPES.find(({ matches }) => matches(bytes));
  if (!type) return null;
  try {
    const size = type.size(bytes);
    return size?.width > 0 && size.height > 0 ? { mimeType: type.mimeType, ...size } : null;
  } catch {
    return null; // cut off before the size
  }
}

module.exports = { describeImage };
