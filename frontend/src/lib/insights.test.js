import { describe, it, expect } from 'vitest';
import { activityLevel, describePace, studyTime } from './insights';

describe('study progress', () => {
  it('marks untimed activity and increases the shade with study time', () => {
    expect(activityLevel({ topics: 1 })).toBeGreaterThan(0);
    expect(activityLevel({ reviews: 1 })).toBeGreaterThan(0);
    expect([0, 1, 1800, 3600, 7200].map((seconds) => activityLevel({ seconds }))).toEqual([0, 1, 2, 3, 4]);
  });

  it('keeps even a few seconds visible and rounds longer sessions to minutes', () => {
    expect(studyTime(0)).toBe('0 min');
    expect(studyTime(29)).toBe('29 sec');
    expect(studyTime(3599)).toBe('1 h');
  });

  it('explains the sample needed and describes time above, below and near the plan', () => {
    expect(describePace({ ratio: null, topics: 2 })).toContain('1 more topic');
    expect(describePace({ ratio: 0.8, topics: 3 })).toContain('20% less time');
    expect(describePace({ ratio: 1.004, topics: 3 })).toContain('about as long');
    expect(describePace({ ratio: 1.3, topics: 3 })).toContain('30% longer');
  });
});
