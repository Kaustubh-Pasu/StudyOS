import { describe, it, expect } from 'vitest';
import {
  NO_DOCUMENT,
  addDocument,
  describeDocument,
  documentProblem,
  hasDocument,
  movePhoto,
} from './documents';

const FILE = new File(['%PDF'], 'week5.pdf');
const photo = (name, jpeg = new Blob(['jpeg'])) => ({ id: name, name, jpeg });
const PHOTOS = [photo('IMG_1.heic'), photo('IMG_2.png')];

describe('documentProblem', () => {
  it.each([
    ['no file', {}, 'Choose a PDF.'],
    ['a file', { file: FILE }, null],
    ['text left in another field', { text: 'Week 5' }, 'Choose a PDF.'],
    ['only spaces', { mode: 'text', file: FILE, text: ' \n' }, 'Paste some text.'],
    ['text', { mode: 'text', text: 'Week 5' }, null],
    ['no photos', { mode: 'photos', file: FILE }, 'Choose a photo.'],
    ['photos', { mode: 'photos', photos: PHOTOS }, null],
    ['a photo that is still converting', { mode: 'photos', photos: [...PHOTOS, photo('c', null)] },
      'Wait until your photos are ready.'],
  ])('checks %s', (_, document, problem) => {
    expect(documentProblem({ ...NO_DOCUMENT, ...document })).toBe(problem);
  });
});

describe('addDocument', () => {
  const fields = (mode) => {
    const form = new FormData();
    addDocument(form, { mode, file: FILE, photos: PHOTOS, text: 'Week 5' });
    return [...form.entries()].map(([key, value]) => [key, value.name ?? value]);
  };

  it('sends only what the student can see', () => {
    expect(fields('pdf')).toEqual([['syllabus', 'week5.pdf']]);
    expect(fields('text')).toEqual([['syllabusText', 'Week 5']]);
  });

  it('sends photos in order, under their own names', () => {
    expect(fields('photos')).toEqual([['images', 'IMG_1.heic'], ['images', 'IMG_2.png']]);
  });
});

describe('hasDocument', () => {
  it('counts a file, photos or text in any field, but not spaces', () => {
    const has = (document) => hasDocument({ ...NO_DOCUMENT, ...document });
    expect(has({})).toBe(false);
    expect(has({ text: ' \n' })).toBe(false);
    expect(has({ mode: 'text', file: FILE })).toBe(true);
    expect(has({ text: 'Week 5' })).toBe(true);
    expect(has({ photos: PHOTOS })).toBe(true);
  });
});

describe('describeDocument', () => {
  it.each([
    [{ mode: 'pdf', file: FILE }, 'week5.pdf'],
    [{ mode: 'photos', photos: PHOTOS.slice(0, 1) }, 'IMG_1.heic'],
    [{ mode: 'photos', photos: PHOTOS }, '2 photos'],
    [{ mode: 'text' }, 'the pasted text'],
  ])('names what is read', (document, text) => {
    expect(describeDocument({ ...NO_DOCUMENT, ...document })).toBe(text);
  });
});

describe('movePhoto', () => {
  it('moves one photo and keeps the others in order', () => {
    expect(movePhoto(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(movePhoto(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
  });
});
