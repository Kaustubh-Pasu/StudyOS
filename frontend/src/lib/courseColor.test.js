import { describe, it, expect } from 'vitest';
import { courseColorNumber } from './courseColor';

describe('courseColorNumber', () => {
  it('gives the first eight courses different colors, then starts again', () => {
    const ids = Array.from({ length: 9 }, (_, i) => `course-${i}`);
    expect(ids.map((id) => courseColorNumber(ids, id))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 1]);
  });

  it('gives a course outside the list a steady color', () => {
    const number = courseColorNumber([], 'cs-2114-abc');
    expect(number).toBe(courseColorNumber(['other'], 'cs-2114-abc'));
    expect(number).toBeGreaterThanOrEqual(1);
    expect(number).toBeLessThanOrEqual(8);
  });
});
