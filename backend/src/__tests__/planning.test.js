const { isValidDate, addDays, weekdayName, toLocalDate } = require('../lib/dates');
const { buildPlan, findMissed, suggestFix, conceptMinutes } = require('../services/scheduler');

const TODAY = '2026-07-06'; // a Monday
const ALL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function concepts(prefix, count, difficulty = 4) {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${i + 1}`,
    name: `${prefix} concept ${i + 1}`,
    difficulty,
  }));
}

function assessment(date, type = 'exam') {
  return { type, date, description: `${type} on ${date}` };
}

function course(id, { mode = null, modules }) {
  return { id, name: `Course ${id}`, mode, modules };
}

function mod(id, conceptList, assessmentDates) {
  return { id, name: `Module ${id}`, concepts: conceptList, assessmentDates };
}

function makeInput(courses, overrides = {}) {
  return {
    courses,
    prefs: { availableDays: ALL_DAYS, dailyHours: 2 },
    today: TODAY,
    finishedIds: new Set(),
    minutesDoneToday: 0,
    ...overrides,
  };
}

function dateOf(plan, conceptId) {
  return plan.find((p) => p.conceptId === conceptId).date;
}

function singleCourse(count, examDate, difficulty = 4) {
  return course('A', {
    modules: [mod('m1', concepts('c', count, difficulty), [assessment(examDate)])],
  });
}

describe('dates', () => {
  test('isValidDate accepts only real YYYY-MM-DD dates', () => {
    expect(isValidDate('2026-07-06')).toBe(true);
    expect(isValidDate('2024-02-29')).toBe(true);
    expect(isValidDate('2026-02-30')).toBe(false);
    expect(isValidDate('2026-02-29')).toBe(false);
    expect(isValidDate('2026-13-01')).toBe(false);
    expect(isValidDate('2026-7-6')).toBe(false);
    expect(isValidDate('TBD')).toBe(false);
    expect(isValidDate('')).toBe(false);
    expect(isValidDate(null)).toBe(false);
    expect(isValidDate(undefined)).toBe(false);
    expect(isValidDate(20260706)).toBe(false);
    expect(isValidDate(new Date())).toBe(false);
  });

  test('addDays crosses month, year and leap-day boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2026-07-06', -7)).toBe('2026-06-29');
    expect(addDays('2026-07-06', 0)).toBe('2026-07-06');
    expect(addDays('2026-01-01', 365)).toBe('2027-01-01');
  });

  test('addDays is correct across US daylight-saving changes', () => {
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
    expect(addDays('2026-03-01', 14)).toBe('2026-03-15');
  });

  test('weekdayName names the weekday', () => {
    expect(weekdayName('2026-07-06')).toBe('Monday');
    expect(weekdayName('2026-07-12')).toBe('Sunday');
    expect(weekdayName('2026-03-08')).toBe('Sunday');
    expect(weekdayName('2024-02-29')).toBe('Thursday');
  });

  test('toLocalDate uses the local parts of a Date', () => {
    expect(toLocalDate(new Date(2026, 6, 6, 23, 59))).toBe('2026-07-06');
    expect(toLocalDate(new Date(2026, 0, 1, 0, 0))).toBe('2026-01-01');
  });
});

describe('conceptMinutes', () => {
  test('is 30 minutes per difficulty point', () => {
    expect(conceptMinutes(1)).toBe(30);
    expect(conceptMinutes(4)).toBe(120);
  });
});

describe('buildPlan', () => {
  test('places every concept, even far past the exam', () => {
    const input = makeInput([singleCourse(200, '2026-07-10')]);
    const plan = buildPlan(input);
    expect(plan).toHaveLength(200);

    const missed = findMissed({ ...input, plan });
    expect(missed).toHaveLength(1);
    expect(missed[0].conceptCount).toBe(196);
    expect(suggestFix(input)).toEqual({ action: 'reduce_work' });
  });

  test('suggests hours that really fit the work', () => {
    const input = makeInput([singleCourse(10, '2026-07-10', 2)]);
    const plan = buildPlan(input);
    const missed = findMissed({ ...input, plan });
    expect(missed.map((m) => m.conceptCount)).toEqual([2]);

    const fix = suggestFix(input);
    expect(fix).toEqual({ action: 'increase_hours', dailyHours: 3 });

    const rebuilt = buildPlan({ ...input, prefs: { ...input.prefs, dailyHours: 3 } });
    expect(findMissed({ ...input, plan: rebuilt })).toEqual([]);
  });

  test('suggests rescheduling when current hours are enough', () => {
    const input = makeInput([singleCourse(1, '2026-07-10')]);
    const stalePlan = [{ conceptId: 'c1', date: '2026-07-03', position: 0 }];
    const missed = findMissed({ ...input, plan: stalePlan });
    expect(missed).toHaveLength(1);
    expect(missed[0].conceptCount).toBe(1);
    expect(suggestFix(input)).toEqual({ action: 'reschedule' });
  });

  test('does not let missed work delay another exam', () => {
    const a = course('A', { modules: [mod('a1', concepts('a', 3), [assessment('2026-07-08')])] });
    const b = course('B', { modules: [mod('b1', concepts('b', 1), [assessment('2026-07-09')])] });
    const plan = buildPlan(makeInput([a, b]));
    expect(dateOf(plan, 'b1')).toBe('2026-07-08');
    expect(dateOf(plan, 'a3')).toBe('2026-07-09');
  });

  test('ahead moves a course earlier', () => {
    const build = (aMode) =>
      buildPlan(
        makeInput([
          course('A', { mode: aMode, modules: [mod('a', concepts('a', 1), [assessment('2026-07-20')])] }),
          course('B', { modules: [mod('b', concepts('b', 1), [assessment('2026-07-15')])] }),
        ])
      );
    const onPace = build('on-pace');
    expect(dateOf(onPace, 'b1')).toBe('2026-07-06');
    expect(dateOf(onPace, 'a1')).toBe('2026-07-07');

    const ahead = build('ahead');
    expect(dateOf(ahead, 'a1')).toBe('2026-07-06');
    expect(dateOf(ahead, 'b1')).toBe('2026-07-07');
  });

  test('null mode behaves like on-pace', () => {
    const input = makeInput([
      course('A', { mode: null, modules: [mod('a', concepts('a', 1), [assessment('2026-07-20')])] }),
      course('B', { modules: [mod('b', concepts('b', 1), [assessment('2026-07-15')])] }),
    ]);
    expect(dateOf(buildPlan(input), 'b1')).toBe('2026-07-06');
  });

  test('ahead never causes a missed assessment', () => {
    const input = makeInput([
      course('A', { mode: 'ahead', modules: [mod('a', concepts('a', 2), [assessment('2026-07-12')])] }),
      course('B', { modules: [mod('b', concepts('b', 2), [assessment('2026-07-08')])] }),
    ]);
    const plan = buildPlan(input);
    expect(findMissed({ ...input, plan })).toEqual([]);
    expect(dateOf(plan, 'b1')).toBe('2026-07-06');
  });

  test('counts work already finished today', () => {
    const input = makeInput([singleCourse(3, '2026-07-30')], { minutesDoneToday: 120 });
    const plan = buildPlan(input);
    expect(plan[0].date).toBe('2026-07-07');
    expect(plan[0].position).toBe(0);
  });

  test('minutesDoneToday leaves room for work that still fits today', () => {
    const input = makeInput([singleCourse(3, '2026-07-30', 2)], { minutesDoneToday: 60 });
    const plan = buildPlan(input);
    expect(plan.filter((p) => p.date === TODAY)).toHaveLength(1);
  });

  test('gives an oversized concept its own day', () => {
    const input = makeInput([singleCourse(2, '2026-07-30')], {
      prefs: { availableDays: ALL_DAYS, dailyHours: 1 },
    });
    expect(buildPlan(input)).toEqual([
      { conceptId: 'c1', date: '2026-07-06', position: 0 },
      { conceptId: 'c2', date: '2026-07-07', position: 0 },
    ]);
  });

  test('numbers positions from 0 within each day', () => {
    const input = makeInput([singleCourse(4, '2026-07-30', 2)]);
    expect(buildPlan(input)).toEqual([
      { conceptId: 'c1', date: '2026-07-06', position: 0 },
      { conceptId: 'c2', date: '2026-07-06', position: 1 },
      { conceptId: 'c3', date: '2026-07-07', position: 0 },
      { conceptId: 'c4', date: '2026-07-07', position: 1 },
    ]);
  });

  test('treats impossible dates as undated', () => {
    const undated = course('A', {
      modules: [
        mod('m1', concepts('a', 1), [assessment('2026-02-30')]),
        mod('m2', concepts('b', 1), [assessment('TBD')]),
        mod('m3', concepts('c', 1), [assessment(null)]),
      ],
    });
    const input = makeInput([undated]);
    const plan = buildPlan(input);
    expect(plan).toHaveLength(3);
    expect(findMissed({ ...input, plan })).toEqual([]);
  });

  test('skips finished concepts and unavailable days', () => {
    const input = makeInput([singleCourse(3, '2026-07-30')], {
      finishedIds: new Set(['c1']),
      prefs: { availableDays: ['Wednesday'], dailyHours: 2 },
    });
    expect(buildPlan(input)).toEqual([
      { conceptId: 'c2', date: '2026-07-08', position: 0 },
      { conceptId: 'c3', date: '2026-07-15', position: 0 },
    ]);
  });

  test('returns an empty plan with no available days', () => {
    const input = makeInput([singleCourse(3, '2026-07-30')], {
      prefs: { availableDays: [], dailyHours: 2 },
    });
    expect(buildPlan(input)).toEqual([]);
    expect(buildPlan({ ...input, prefs: { dailyHours: 2 } })).toEqual([]);
  });

  test('falls back to 2 hours when dailyHours is missing or invalid', () => {
    const base = makeInput([singleCourse(2, '2026-07-30', 2)]);
    for (const dailyHours of [undefined, 0, -1, 'abc', NaN]) {
      const plan = buildPlan({ ...base, prefs: { availableDays: ALL_DAYS, dailyHours } });
      expect(plan.map((p) => p.date)).toEqual(['2026-07-06', '2026-07-06']);
    }
  });

  test('orders by deadline, module position, concept position, difficulty, course order', () => {
    const a = course('A', {
      modules: [
        mod('a1', [{ id: 'a-easy', name: 'e', difficulty: 1 }, { id: 'a-hard', name: 'h', difficulty: 3 }], []),
      ],
    });
    const b = course('B', {
      modules: [
        mod('b1', [{ id: 'b-hard', name: 'h', difficulty: 3 }], []),
        mod('b2', [{ id: 'b-late', name: 'l', difficulty: 5 }], []),
      ],
    });
    const input = makeInput([a, b], { prefs: { availableDays: ALL_DAYS, dailyHours: 0.5 } });
    // Module 1 before module 2; each course keeps its own order; at the same
    // position the harder concept goes first.
    expect(buildPlan(input).map((p) => p.conceptId)).toEqual(['b-hard', 'a-easy', 'a-hard', 'b-late']);
  });

  test('keeps the confirmed order of concepts within a module', () => {
    const a = course('A', {
      modules: [
        mod('a1', [{ id: 'intro', name: 'Intro', difficulty: 1 }, { id: 'proofs', name: 'Proofs', difficulty: 5 }], []),
      ],
    });
    const input = makeInput([a], { prefs: { availableDays: ALL_DAYS, dailyHours: 0.5 } });
    expect(buildPlan(input).map((p) => p.conceptId)).toEqual(['intro', 'proofs']);
  });

  test('gives the same plan for the same input', () => {
    const input = makeInput([
      singleCourse(30, '2026-07-20', 3),
      course('B', { mode: 'ahead', modules: [mod('b1', concepts('b', 20, 2), [assessment('2026-07-25')])] }),
    ]);
    expect(buildPlan(input)).toEqual(buildPlan(input));
  });

  test('does not mutate its input', () => {
    const input = makeInput([singleCourse(5, '2026-07-10')]);
    const snapshot = JSON.stringify(input.courses);
    buildPlan(input);
    expect(JSON.stringify(input.courses)).toBe(snapshot);
  });
});

describe('findMissed', () => {
  test('lists assessments by date, then course order, and omits zero counts', () => {
    const a = course('A', {
      modules: [
        mod('a1', concepts('a', 1), [assessment('2026-07-09', 'quiz')]),
        mod('a2', concepts('x', 1), [assessment('2026-07-08')]),
      ],
    });
    const b = course('B', { modules: [mod('b1', concepts('b', 1), [assessment('2026-07-08')])] });
    const input = makeInput([a, b]);
    const missed = findMissed({ ...input, plan: [] });
    expect(missed.map((m) => [m.courseId, m.date, m.type])).toEqual([
      ['A', '2026-07-08', 'exam'],
      ['B', '2026-07-08', 'exam'],
      ['A', '2026-07-09', 'quiz'],
    ]);
    expect(missed[0]).toEqual({
      courseId: 'A',
      courseName: 'Course A',
      type: 'exam',
      date: '2026-07-08',
      description: 'exam on 2026-07-08',
      conceptCount: 1,
    });

    const covered = [{ conceptId: 'x1', date: '2026-07-07', position: 0 }];
    expect(findMissed({ ...input, plan: covered }).map((m) => m.courseId)).toEqual(['B', 'A']);
  });

  test('ignores assessments that are not after today and finished concepts', () => {
    const c = course('A', {
      modules: [mod('m', concepts('c', 2), [assessment('2026-07-06'), assessment('2026-07-01'), assessment('2026-07-10')])],
    });
    const input = makeInput([c], { finishedIds: new Set(['c1']) });
    const missed = findMissed({ ...input, plan: [] });
    expect(missed).toHaveLength(1);
    expect(missed[0].date).toBe('2026-07-10');
    expect(missed[0].conceptCount).toBe(1);
  });

  test('treats work planned on or after the assessment as missed', () => {
    const input = makeInput([singleCourse(2, '2026-07-10')]);
    const plan = [
      { conceptId: 'c1', date: '2026-07-09', position: 0 },
      { conceptId: 'c2', date: '2026-07-10', position: 0 },
    ];
    expect(findMissed({ ...input, plan })[0].conceptCount).toBe(1);
  });
});

describe('suggestFix', () => {
  test('tries the next half hour above the current hours', () => {
    // 30-minute concepts, 4 days before the exam. At 2.2 h (132 min) 4 fit a day,
    // so 16 of 17 are on time; at 2.5 h (150 min) 5 fit a day, so all 17 are.
    const input = makeInput([singleCourse(17, '2026-07-10', 1)], {
      prefs: { availableDays: ALL_DAYS, dailyHours: 2.2 },
    });
    expect(suggestFix(input)).toEqual({ action: 'increase_hours', dailyHours: 2.5 });
  });

  test('gives up when even 12 hours a day is not enough', () => {
    const input = makeInput([singleCourse(200, '2026-07-10')], {
      prefs: { availableDays: ALL_DAYS, dailyHours: 12 },
    });
    expect(suggestFix(input)).toEqual({ action: 'reduce_work' });
  });

  test('reschedules when nothing is missed', () => {
    expect(suggestFix(makeInput([singleCourse(2, '2026-07-30')]))).toEqual({ action: 'reschedule' });
  });
});

describe('performance', () => {
  test('plans a few thousand concepts', () => {
    const big = course('A', {
      modules: Array.from({ length: 20 }, (_, i) =>
        mod(`m${i}`, concepts(`m${i}-`, 200, 2), [assessment(addDays(TODAY, 30 + i * 10))])
      ),
    });
    const plan = buildPlan(makeInput([big]));
    expect(plan).toHaveLength(4000);
  });
});
