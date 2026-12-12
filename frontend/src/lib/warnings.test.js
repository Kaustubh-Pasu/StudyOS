import { describe, it, expect } from 'vitest';
import { warningLines } from './warnings';

function assessment(overrides = {}) {
  return {
    courseId: 'c1',
    courseName: 'CS 101',
    type: 'exam',
    date: '2026-07-10',
    description: '',
    conceptCount: 12,
    ...overrides,
  };
}

const REDUCE_ADVICE =
  "Adding hours alone won't fit them all. Add study days or focus on the most important concepts.";

describe('warningLines', () => {
  it('returns null when no assessment is affected', () => {
    expect(warningLines({ assessments: [], fix: null })).toBeNull();
  });

  it('returns null when there are no warnings at all', () => {
    expect(warningLines(null)).toBeNull();
    expect(warningLines(undefined)).toBeNull();
  });

  it('explains a reschedule fix', () => {
    const lines = warningLines({
      assessments: [assessment({ conceptCount: 3 })],
      fix: { action: 'reschedule' },
    });
    expect(lines).toEqual({
      items: [
        { key: 'c1|exam|2026-07-10', text: "3 concepts aren't planned before your CS 101 exam Jul 10." },
      ],
      advice: 'Reschedule to fit them in.',
    });
  });

  it('suggests more hours', () => {
    const lines = warningLines({
      assessments: [assessment()],
      fix: { action: 'increase_hours', dailyHours: 3.5 },
    });
    expect(lines).toEqual({
      items: [{ key: 'c1|exam|2026-07-10', text: "12 concepts won't fit before your CS 101 exam Jul 10." }],
      advice: '3.5 h/day would cover them.',
    });
  });

  it('shows whole hours as given', () => {
    const lines = warningLines({
      assessments: [assessment()],
      fix: { action: 'increase_hours', dailyHours: 3 },
    });
    expect(lines.advice).toBe('3 h/day would cover them.');
  });

  it('says hours alone will not help when work must be reduced', () => {
    const lines = warningLines({
      assessments: [assessment()],
      fix: { action: 'reduce_work' },
    });
    expect(lines).toEqual({
      items: [{ key: 'c1|exam|2026-07-10', text: "12 concepts won't fit before your CS 101 exam Jul 10." }],
      advice: REDUCE_ADVICE,
    });
  });

  it('uses singular wording for one concept', () => {
    const planned = warningLines({
      assessments: [assessment({ conceptCount: 1 })],
      fix: { action: 'reschedule' },
    });
    const fit = warningLines({
      assessments: [assessment({ conceptCount: 1 })],
      fix: { action: 'reduce_work' },
    });
    expect(planned.items.map((i) => i.text)).toEqual([
      "1 concept isn't planned before your CS 101 exam Jul 10.",
    ]);
    expect(fit.items.map((i) => i.text)).toEqual(["1 concept won't fit before your CS 101 exam Jul 10."]);
  });

  it('lists one item per assessment in order', () => {
    const lines = warningLines({
      assessments: [
        assessment(),
        assessment({ courseName: 'Bio 200', type: 'quiz', date: '2026-07-12', conceptCount: 1 }),
      ],
      fix: { action: 'increase_hours', dailyHours: 4 },
    });
    expect(lines.items.map((i) => i.text)).toEqual([
      "12 concepts won't fit before your CS 101 exam Jul 10.",
      "1 concept won't fit before your Bio 200 quiz Jul 12.",
    ]);
    expect(lines.advice).toBe('4 h/day would cover them.');
  });

  it('merges entries of the same exam into one line with summed counts', () => {
    const lines = warningLines({
      assessments: [
        assessment({ conceptCount: 5 }),
        assessment({ courseName: 'Bio 200', type: 'quiz', date: '2026-07-12', conceptCount: 1 }),
        assessment({ conceptCount: 7 }),
      ],
      fix: { action: 'increase_hours', dailyHours: 4 },
    });
    expect(lines.items).toEqual([
      { key: 'c1|exam|2026-07-10', text: "12 concepts won't fit before your CS 101 exam Jul 10." },
      { key: 'c1|quiz|2026-07-12', text: "1 concept won't fit before your Bio 200 quiz Jul 12." },
    ]);
  });

  it('keeps different exams of one course separate', () => {
    const lines = warningLines({
      assessments: [
        assessment({ conceptCount: 2 }),
        assessment({ type: 'quiz', conceptCount: 3 }),
        assessment({ date: '2026-08-01', conceptCount: 4 }),
      ],
      fix: { action: 'reduce_work' },
    });
    expect(lines.items.map((i) => i.key)).toEqual([
      'c1|exam|2026-07-10',
      'c1|quiz|2026-07-10',
      'c1|exam|2026-08-01',
    ]);
    expect(new Set(lines.items.map((i) => i.key)).size).toBe(3);
  });

  it('calls an assessment with no type an assessment', () => {
    for (const type of [null, undefined, '']) {
      const lines = warningLines({
        assessments: [assessment({ type, conceptCount: 2 })],
        fix: { action: 'reduce_work' },
      });
      expect(lines.items[0].text).toBe("2 concepts won't fit before your CS 101 assessment Jul 10.");
    }
  });
});
