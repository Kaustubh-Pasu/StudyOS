// Turns a photo or screenshot into a JPEG that any provider can read: upright, at most
// 2,000 pixels long, on white, and without its hidden location data. Everything happens in
// the browser, so a photo never goes anywhere to be converted.
import heicConverterUrl from 'heic-to/csp?url';

export const PHOTO_TYPES = 'image/jpeg,image/png,image/webp,.heic,.heif';
export const MAX_PHOTOS = 8; // also checked by the server

const MAX_SIDE = 2000;
const QUALITY = 0.85;
const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'];

// Goes by the first bytes, because photos are often renamed or come without a type.
export async function isHeic(file) {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const text = String.fromCharCode(...bytes);
  return text.slice(4, 8) === 'ftyp' && HEIC_BRANDS.includes(text.slice(8, 12));
}

// The size that fits in MAX_SIDE, never larger than the original.
export function fitSize(width, height) {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

// An <img> applies the photo's own rotation, also when it is drawn.
async function decode(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// 3 MB, so it is only loaded for a HEIC photo that the browser can't open. It is used as
// published, in a file of its own; see public/third-party-licenses.txt.
async function convertHeic(blob) {
  const { heicTo } = await import(/* @vite-ignore */ heicConverterUrl);
  return heicTo({ blob, type: 'image/jpeg', quality: 0.92 });
}

function drawJpeg(image) {
  const { width, height } = fitSize(image.naturalWidth, image.naturalHeight);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; // behind transparent areas
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No image'))), 'image/jpeg', QUALITY);
  });
}

// Rejects with a message for the student. `steps` can be replaced in tests.
export async function toJpeg(file, steps = { decode, convertHeic, drawJpeg }) {
  const heic = await isHeic(file);
  try {
    const image = await steps.decode(file).catch(async (err) => {
      if (!heic) throw err;
      return steps.decode(await steps.convertHeic(file));
    });
    return await steps.drawJpeg(image);
  } catch {
    throw new Error(
      heic
        ? `${file.name} couldn't be converted. Export it as a JPEG and add that instead.`
        : `${file.name} couldn't be opened. Add a JPEG, PNG, WebP or HEIC photo.`
    );
  }
}
