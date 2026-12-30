import { describe, it, expect } from 'vitest';
import {
  assessmentSuggestions,
  describeStanding,
  liveStanding,
  standing,
  validateDraft,
  weightNotice,
} from './grades';

describe('standing & describeStanding', () => {
  it('formats needed percentage when target is reachable', () => {
    const metrics = standing(
      [
        { weight: 50, score: 96, maxScore: 100 },
        { weight: 50, score: null, maxScore: 100 },
      ],
      90
    );
    expect(metrics.needed).toBe(84);
    expect(describeStanding(metrics, 90)).toBe("You need 84% on what's left to reach 90%.");
  });

  it('says already there when lowest possible meets or exceeds target', () => {
    const metrics = standing(
      [
        { weight: 95, score: 100, maxScore: 100 },
        { weight: 5, score: null, maxScore: 100 },
      ],
      90
    );
    expect(metrics.needed).toBe(0);
    expect(describeStanding(metrics, 90)).toMatch(/already there/i);
  });

  it('says out of reach with best possible when target cannot be met without extra credit', () => {
    const metrics = standing(
      [
        { weight: 50, score: 74, maxScore: 100 },
        { weight: 50, score: null, maxScore: 100 },
      ],
      90
    );
    expect(metrics.highest).toBe(87);
    expect(describeStanding(metrics, 90)).toMatch(/out of reach.*best possible is 87%/i);
  });

  it('handles no target, all graded, and zero total weight', () => {
    expect(describeStanding(standing([], 90), 90)).toBe('Add weights to see your standing.');

    const open = standing(
      [
        { weight: 50, score: 80, maxScore: 100 },
        { weight: 50, score: null, maxScore: 100 },
      ],
      null
    );
    expect(describeStanding(open, null)).toBe(
      'Current standing is 80% (40%–90% possible). Set a target to see what you need.'
    );

    const done = standing([{ weight: 100, score: 92, maxScore: 100 }], 90);
    expect(describeStanding(done, 90)).toBe(
      'Final standing is 92% — you reached your 90% target.'
    );
  });
});

describe('weightNotice', () => {
  it('returns null when there are no items or weights sum to 100', () => {
    expect(weightNotice(0, 0)).toBeNull();
    expect(weightNotice(100, 3)).toBeNull();
  });

  it('explains when weights are under or over 100', () => {
    expect(weightNotice(75, 2)).toBe('Weights add up to 75%, not 100% (25% unallocated).');
    expect(weightNotice(115, 3)).toBe('Weights add up to 115%, over 100%.');
  });
});

describe('assessmentSuggestions', () => {
  it('returns unique assessment names using description else capitalized type', () => {
    const course = {
      dates: [
        { type: 'quiz', description: '' },
        { type: 'quiz', description: '   ' },
        { type: 'midterm', description: 'Midterm 1' },
        { type: 'exam', description: 'midterm  1' },
        { type: 'final', description: '' },
        { type: '', description: '' },
      ],
    };
    expect(assessmentSuggestions(course)).toEqual(['Quiz', 'Midterm 1', 'Final']);
  });
});

describe('liveStanding & validateDraft', () => {
  it('computes live standing even while a new row is incomplete', () => {
    const result = liveStanding({
      target: '90',
      items: [
        { name: 'Midterm', weight: '50', score: '96', maxScore: '100' },
        { name: 'Final', weight: '50', score: '', maxScore: '100' },
        { name: 'Draft', weight: '', score: '', maxScore: '100' },
      ],
    });
    expect(result.target).toBe(90);
    expect(result.standing.needed).toBe(84);
  });

  it('validates fields and allows extra credit', () => {
    const ok = validateDraft({
      target: '90',
      items: [{ id: '1', name: 'Bonus Lab', weight: '20', score: '25', maxScore: '20' }],
    });
    expect(ok).toEqual({
      value: {
        target: 90,
        items: [{ id: '1', name: 'Bonus Lab', weight: 20, score: 25, maxScore: 20 }],
      },
    });

    expect(validateDraft({ target: '120', items: [] }).error).toMatch(/Target/);
    expect(
      validateDraft({ target: '', items: [{ name: '', weight: '10', score: '', maxScore: '100' }] })
        .error
    ).toMatch(/name/);
    expect(
      validateDraft({
        target: '',
        items: [{ name: 'Quiz', weight: '10', score: '', maxScore: '0' }],
      }).error
    ).toMatch(/Max score/);
  });
});
