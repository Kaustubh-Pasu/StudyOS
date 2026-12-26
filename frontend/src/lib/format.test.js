import { describe, it, expect } from 'vitest';
import { describeFiles, formatBytes, formatDate, formatMinutes, isSameName, joinNames, pluralize } from './format';

describe('formatBytes', () => {
  it.each([
    [0, '0 KB'],
    [310, '1 KB'],
    [122880, '120 KB'],
    [2.5 * 1024 * 1024, '2.5 MB'],
  ])('%d bytes is %s', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});

describe('pluralize', () => {
  it('adds an s unless there is exactly one', () => {
    expect([0, 1, 2].map((n) => pluralize(n, 'course'))).toEqual(['0 courses', '1 course', '2 courses']);
  });
});

describe('formatDate', () => {
  it('is null for a missing or unreadable date', () => {
    expect(formatDate(null)).toBeNull();
    expect(formatDate('someday')).toBeNull();
    expect(formatDate('2026-12-12T12:00:00')).toContain('2026');
  });
});

describe('joinNames', () => {
  it.each([
    [['Arrays'], 'Arrays'],
    [['Arrays', 'Trees'], 'Arrays and Trees'],
    [['Arrays', 'Trees', 'Graphs'], 'Arrays, Trees and Graphs'],
  ])('%j', (names, text) => expect(joinNames(names)).toBe(text));
});

describe('isSameName', () => {
  it('ignores capitals and extra spaces only', () => {
    expect(isSameName(' chain  Rule', 'Chain rule')).toBe(true);
    expect(isSameName('Chain rule', 'Chain rules')).toBe(false);
  });
});

describe('formatMinutes', () => {
  it.each([
    [0, '0 min'],
    [45, '45 min'],
    [60, '1 h'],
    [150, '2 h 30 min'],
  ])('%d is %s', (minutes, text) => expect(formatMinutes(minutes)).toBe(text));
});

describe('describeFiles', () => {
  it('names up to two files and counts more', () => {
    expect(describeFiles(['a.pdf'])).toBe('a.pdf');
    expect(describeFiles(['a.jpg', 'b.jpg'])).toBe('a.jpg and b.jpg');
    expect(describeFiles(['a.jpg', 'b.jpg', 'c.jpg'])).toBe('3 photos');
  });
});
