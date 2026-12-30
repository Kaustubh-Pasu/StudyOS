import { describe, it, expect, vi } from 'vitest';
import { fitSize, isHeic, toJpeg } from './images';

const bytes = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const HEIC = bytes('\0\0\0\x18ftypheic\0\0\0\0mif1heic');
const JPEG = bytes('\xff\xd8\xff\xe0\0\x10JFIF\0\x01');
const file = (content, name, type = '') => new File([content], name, { type });

describe('isHeic', () => {
  it.each([
    ['a HEIC photo', file(HEIC, 'IMG_1.heic', 'image/heic'), true],
    ['one with the wrong name', file(HEIC, 'IMG_1.jpg', 'image/jpeg'), true],
    ['one without a type', file(HEIC, 'photo'), true],
    ['a JPEG named .heic', file(JPEG, 'IMG_1.heic', 'image/heic'), false],
    ['an MP4, which starts alike', file(bytes('\0\0\0\x18ftypisom\0\0\0\0'), 'a.heic'), false],
    ['an empty file', file('', 'a.heic'), false],
  ])('checks the contents of %s', async (_what, photo, expected) => {
    expect(await isHeic(photo)).toBe(expected);
  });
});

describe('fitSize', () => {
  it.each([
    [4032, 3024, 2000, 1500],
    [3024, 4032, 1500, 2000],
    [800, 600, 800, 600],
  ])('%i x %i becomes %i x %i', (width, height, w, h) => {
    expect(fitSize(width, height)).toEqual({ width: w, height: h });
  });
});

describe('toJpeg', () => {
  const steps = (overrides = {}) => ({
    decode: vi.fn(async (blob) => ({ from: blob })),
    convertHeic: vi.fn(async () => 'converted'),
    drawJpeg: vi.fn(async (image) => ({ jpegOf: image.from })),
    ...overrides,
  });

  it('uses the browser for a HEIC photo when it can', async () => {
    const s = steps();
    const photo = file(HEIC, 'a.heic');
    expect(await toJpeg(photo, s)).toEqual({ jpegOf: photo });
    expect(s.convertHeic).not.toHaveBeenCalled();
  });

  it('uses the converter when the browser cannot', async () => {
    const s = steps();
    s.decode.mockRejectedValueOnce(new Error('unsupported'));
    expect(await toJpeg(file(HEIC, 'a.heic'), s)).toEqual({ jpegOf: 'converted' });
    expect(s.convertHeic).toHaveBeenCalledTimes(1);
  });

  it('explains a HEIC photo that cannot be converted', async () => {
    const s = steps({
      decode: async () => { throw new Error('unsupported'); },
      convertHeic: async () => { throw new Error('damaged'); },
    });
    await expect(toJpeg(file(HEIC, 'IMG_2041.heic'), s)).rejects.toThrow(
      "IMG_2041.heic couldn't be converted. Export it as a JPEG and add that instead."
    );
  });

  it('never loads the converter for another file', async () => {
    const s = steps({ decode: async () => { throw new Error('unsupported'); } });
    await expect(toJpeg(file('hello', 'notes.jpg'), s)).rejects.toThrow("notes.jpg couldn't be opened.");
    expect(s.convertHeic).not.toHaveBeenCalled();
  });
});
