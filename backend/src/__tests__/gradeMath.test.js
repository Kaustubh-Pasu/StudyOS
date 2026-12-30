const { standing, checkGradesInput } = require('../services/gradeMath');
const { RequestError } = require('../lib/errors');

describe('standing', () => {
  it('returns null metrics when there are no items', () => {
    expect(standing([], 90)).toEqual({
      current: null,
      gradedWeight: 0,
      totalWeight: 0,
      lowest: null,
      highest: null,
      needed: null,
    });
  });

  it('returns null metrics when all weights are zero', () => {
    expect(standing([{ weight: 0, score: 10, maxScore: 10 }], 90)).toEqual({
      current: null,
      gradedWeight: 0,
      totalWeight: 0,
      lowest: null,
      highest: null,
      needed: null,
    });
  });

  it('handles ungraded items with and without a target', () => {
    const items = [
      { weight: 40, score: null, maxScore: 100 },
      { weight: 60, score: null, maxScore: 100 },
    ];
    expect(standing(items, null)).toEqual({
      current: null,
      gradedWeight: 0,
      totalWeight: 100,
      lowest: 0,
      highest: 100,
      needed: null,
    });
    expect(standing(items, 85)).toEqual({
      current: null,
      gradedWeight: 0,
      totalWeight: 100,
      lowest: 0,
      highest: 100,
      needed: 85,
    });
  });

  it('computes current, lowest, highest and needed for partially graded courses', () => {
    const items = [
      { weight: 50, score: 96, maxScore: 100 },
      { weight: 50, score: null, maxScore: 100 },
    ];
    expect(standing(items, 90)).toEqual({
      current: 96,
      gradedWeight: 50,
      totalWeight: 100,
      lowest: 48,
      highest: 98,
      needed: 84,
    });
  });

  it('supports non-100 maxScore values', () => {
    const items = [
      { weight: 25, score: 18, maxScore: 20 }, // 90%
      { weight: 25, score: 40, maxScore: 50 }, // 80%
      { weight: 50, score: null, maxScore: 100 },
    ];
    expect(standing(items, 85)).toEqual({
      current: 85,
      gradedWeight: 50,
      totalWeight: 100,
      lowest: 42.5,
      highest: 92.5,
      needed: 85,
    });
  });

  it('returns needed = 0 when the target is already guaranteed', () => {
    const items = [
      { weight: 95, score: 100, maxScore: 100 },
      { weight: 5, score: null, maxScore: 100 },
    ];
    expect(standing(items, 90)).toEqual({
      current: 100,
      gradedWeight: 95,
      totalWeight: 100,
      lowest: 95,
      highest: 100,
      needed: 0,
    });
  });

  it('returns needed > 100 when the target is out of reach without extra credit', () => {
    const items = [
      { weight: 50, score: 74, maxScore: 100 },
      { weight: 50, score: null, maxScore: 100 },
    ];
    expect(standing(items, 90)).toEqual({
      current: 74,
      gradedWeight: 50,
      totalWeight: 100,
      lowest: 37,
      highest: 87,
      needed: 106,
    });
  });

  it('returns needed = null when nothing weighted is left to grade', () => {
    const items = [
      { weight: 40, score: 80, maxScore: 100 },
      { weight: 60, score: 90, maxScore: 100 },
    ];
    expect(standing(items, 85)).toEqual({
      current: 86,
      gradedWeight: 100,
      totalWeight: 100,
      lowest: 86,
      highest: 86,
      needed: null,
    });
  });

  it('supports extra credit scores above maxScore', () => {
    const items = [
      { weight: 50, score: 110, maxScore: 100 },
      { weight: 50, score: null, maxScore: 100 },
    ];
    expect(standing(items, 90)).toEqual({
      current: 110,
      gradedWeight: 50,
      totalWeight: 100,
      lowest: 55,
      highest: 105,
      needed: 70,
    });
  });

  it('scales cleanly when weights do not add up to 100', () => {
    const under = [
      { weight: 40, score: 80, maxScore: 100 },
      { weight: 40, score: null, maxScore: 100 },
    ];
    expect(standing(under, 90)).toEqual({
      current: 80,
      gradedWeight: 40,
      totalWeight: 80,
      lowest: 40,
      highest: 90,
      needed: 100,
    });

    const over = [
      { weight: 60, score: 100, maxScore: 100 },
      { weight: 60, score: null, maxScore: 100 },
    ];
    expect(standing(over, 80)).toEqual({
      current: 100,
      gradedWeight: 60,
      totalWeight: 120,
      lowest: 50,
      highest: 100,
      needed: 60,
    });
  });

  it('handles repeating decimals and floating-point sums cleanly', () => {
    const items = [
      { weight: 33.3, score: 2, maxScore: 3 },
      { weight: 33.3, score: null, maxScore: 100 },
      { weight: 33.4, score: null, maxScore: 100 },
    ];
    const result = standing(items, 80);
    expect(result.totalWeight).toBe(100);
    expect(result.current).toBe(66.67);
    expect(result.lowest).toBe(22.2);
    expect(result.highest).toBe(88.9);
    expect(result.needed).toBe(86.66);
  });
});

describe('checkGradesInput', () => {
  it('accepts valid payload with null target and null score', () => {
    const parsed = checkGradesInput({
      target: null,
      items: [{ id: 'a1', name: ' Midterm ', weight: 30, score: null, maxScore: 100 }],
    });
    expect(parsed).toEqual({
      target: null,
      items: [{ id: 'a1', name: 'Midterm', weight: 30, score: null, maxScore: 100 }],
    });
  });

  it('allows extra credit scores above maxScore and zero score/weight', () => {
    const parsed = checkGradesInput({
      target: 90,
      items: [
        { name: 'Bonus', weight: 0, score: 12, maxScore: 10 },
        { name: 'Lab 1', weight: 10, score: 0, maxScore: 20 },
      ],
    });
    expect(parsed.items[0].score).toBe(12);
    expect(parsed.items[1].score).toBe(0);
  });

  it.each([
    ['non-object body', null],
    ['missing items', { target: 90 }],
    ['invalid target', { target: 105, items: [] }],
    ['negative target', { target: -1, items: [] }],
    ['blank item name', { target: 90, items: [{ name: '   ', weight: 10, maxScore: 100 }] }],
    ['weight below 0', { target: 90, items: [{ name: 'Quiz', weight: -5, maxScore: 100 }] }],
    ['weight above 100', { target: 90, items: [{ name: 'Quiz', weight: 101, maxScore: 100 }] }],
    ['maxScore 0', { target: 90, items: [{ name: 'Quiz', weight: 10, maxScore: 0 }] }],
    ['negative maxScore', { target: 90, items: [{ name: 'Quiz', weight: 10, maxScore: -10 }] }],
    ['negative score', { target: 90, items: [{ name: 'Quiz', weight: 10, score: -1, maxScore: 100 }] }],
  ])('rejects %s with RequestError', (_label, payload) => {
    expect(() => checkGradesInput(payload)).toThrow(RequestError);
  });
});
