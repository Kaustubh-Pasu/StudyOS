import { describe, it, expect } from 'vitest';
import { NO_DOCUMENT, addDocument, documentProblem, hasDocument } from './documents';

const FILE = new File(['%PDF'], 'week5.pdf');

describe('documentProblem', () => {
  it.each([
    ['no file', NO_DOCUMENT, 'Choose a PDF.'],
    ['a file', { ...NO_DOCUMENT, file: FILE }, null],
    ['text left in the other field', { mode: 'pdf', file: null, text: 'Week 5' }, 'Choose a PDF.'],
    ['only spaces', { mode: 'text', file: FILE, text: ' \n' }, 'Paste some text.'],
    ['text', { mode: 'text', file: null, text: 'Week 5' }, null],
  ])('checks %s', (_, document, problem) => {
    expect(documentProblem(document)).toBe(problem);
  });
});

describe('addDocument', () => {
  const fields = (document) => {
    const form = new FormData();
    addDocument(form, document);
    return [...form.keys()];
  };

  it('sends only what the student can see', () => {
    expect(fields({ mode: 'pdf', file: FILE, text: 'Week 5' })).toEqual(['syllabus']);
    expect(fields({ mode: 'text', file: FILE, text: 'Week 5' })).toEqual(['syllabusText']);
  });
});

describe('hasDocument', () => {
  it('counts a file or text in either field, but not spaces', () => {
    expect(hasDocument(NO_DOCUMENT)).toBe(false);
    expect(hasDocument({ mode: 'pdf', file: null, text: ' \n' })).toBe(false);
    expect(hasDocument({ mode: 'text', file: FILE, text: '' })).toBe(true);
    expect(hasDocument({ mode: 'pdf', file: null, text: 'Week 5' })).toBe(true);
  });
});
