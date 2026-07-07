import { describe, it, expect } from 'vitest';
import { toDateStr, daysUntil, computeStreak, perCourseProgress, dayLabel, shortDate } from './dashboard';

describe('toDateStr', () => {
  it('formats local Y-M-D, zero-padded', () => {
    expect(toDateStr(new Date(2026, 6, 6))).toBe('2026-07-06');
    expect(toDateStr(new Date(2026, 0, 3))).toBe('2026-01-03');
  });
});

describe('daysUntil', () => {
  it('counts whole days in each direction', () => {
    expect(daysUntil('2026-07-10', '2026-07-06')).toBe(4);
    expect(daysUntil('2026-07-06', '2026-07-06')).toBe(0);
    expect(daysUntil('2026-07-05', '2026-07-06')).toBe(-1);
  });
});

describe('computeStreak', () => {
  const done = (id) => ({ id, courseId: 'c', conceptName: id, completed: true });
  const undone = (id) => ({ id, courseId: 'c', conceptName: id, completed: false });

  it('counts consecutive fully-completed days before today (today itself ignored)', () => {
    const schedule = {
      '2026-07-03': [done('a')],
      '2026-07-04': [done('b')],
      '2026-07-05': [done('c')],
      '2026-07-06': [undone('d')],
    };
    expect(computeStreak(schedule, '2026-07-06')).toBe(3);
  });

  it('stops at the first prior day with an incomplete task', () => {
    const schedule = {
      '2026-07-04': [done('a')],
      '2026-07-05': [done('b'), undone('c')],
    };
    expect(computeStreak(schedule, '2026-07-06')).toBe(0);
  });

  it('skips no-task days (gaps) without breaking the streak', () => {
    const schedule = {
      '2026-07-01': [done('a')],
      '2026-07-04': [done('b')],
    };
    // back from 07-04: done(+1); 07-03/07-02 have no tasks (skip); 07-01 done(+1) => 2
    expect(computeStreak(schedule, '2026-07-05')).toBe(2);
  });

  it('returns 0 for an empty schedule', () => {
    expect(computeStreak({}, '2026-07-06')).toBe(0);
  });
});

describe('perCourseProgress', () => {
  it('counts distinct completed concepts over conceptCount', () => {
    const schedule = {
      '2026-07-01': [
        { courseId: 'cs', conceptName: 'Arrays', completed: true },
        { courseId: 'cs', conceptName: 'Arrays', completed: true }, // duplicate -> once
      ],
      '2026-07-02': [
        { courseId: 'cs', conceptName: 'Trees', completed: true },
        { courseId: 'cs', conceptName: 'Hashing', completed: false },
      ],
    };
    const [p] = perCourseProgress(schedule, [{ id: 'cs', name: 'CS', conceptCount: 8 }]);
    expect(p).toMatchObject({ done: 2, total: 8, pct: 25 });
  });

  it('guards division when conceptCount is 0 (no NaN)', () => {
    const [p] = perCourseProgress({}, [{ id: 'x', name: 'X', conceptCount: 0 }]);
    expect(p.pct).toBe(0);
    expect(Number.isNaN(p.pct)).toBe(false);
  });
});

describe('dayLabel', () => {
  it('labels today / tomorrow / future, with an inline variant', () => {
    expect(dayLabel(0)).toBe('Today');
    expect(dayLabel(-2)).toBe('Today');
    expect(dayLabel(1)).toBe('Tomorrow');
    expect(dayLabel(4)).toBe('In 4d');
    expect(dayLabel(4, { capitalize: false })).toBe('in 4d');
  });
});

describe('shortDate', () => {
  it('formats a short month + day', () => {
    expect(shortDate('2026-07-08')).toBe('Jul 8');
    expect(shortDate('2026-12-25')).toBe('Dec 25');
  });
});
