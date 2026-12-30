const { RATINGS, schedule, describeInterval } = require('../services/recall');

const TODAY = '2028-02-28';

it('spaces the first two good answers, then uses ease and rounds to a whole day', () => {
  const first = schedule({}, 'good', TODAY);
  expect(first).toEqual({ dueOn: '2028-02-29', intervalDays: 1, ease: 2.5, reps: 1, lapses: 0 });
  const second = schedule(first, 'good', first.dueOn);
  expect(second).toMatchObject({ dueOn: '2028-03-03', intervalDays: 3, reps: 2 });
  expect(schedule(second, 'good', second.dueOn)).toMatchObject({ dueOn: '2028-03-11', intervalDays: 8 });
});

it('starts over on a lapse and never lowers ease below 1.3', () => {
  const card = Object.freeze({ intervalDays: 90, ease: 1.4, reps: 5, lapses: 2 });
  const missed = schedule(card, 'again', TODAY);
  expect(missed).toEqual({ intervalDays: 1, dueOn: '2028-02-29', reps: 0, lapses: 3, ease: 1.3 });
  expect(schedule(missed, 'good', missed.dueOn)).toMatchObject({ intervalDays: 1, reps: 1, lapses: 3 });
});

it('uses ease for Good after a first Easy', () => {
  const card = schedule({}, 'easy', TODAY);
  expect(schedule(card, 'good', card.dueOn).intervalDays).toBe(8);
});

it('keeps Again, Hard, Good and Easy in order after every sequence of up to six ratings', () => {
  function check(card, remaining) {
    const next = RATINGS.map((rating) => schedule(card, rating, card.dueOn ?? TODAY));
    const days = next.map((result) => result.intervalDays);
    expect(days).toEqual([...days].sort((a, b) => a - b));
    if (remaining) next.forEach((result) => check(result, remaining - 1));
  }
  check({}, 6);
});

it.each([
  ['hard', 12, 2.35], ['good', 25, 2.5], ['easy', 33, 2.65],
])('uses the previous interval for %s and stops at 365 days', (rating, intervalDays, ease) => {
  const card = { intervalDays: 10, reps: 3 };
  expect(schedule(card, rating, TODAY)).toMatchObject({ intervalDays, ease, reps: 4 });
  expect(schedule({ ...card, intervalDays: 350 }, rating, TODAY).intervalDays).toBe(365);
});

it('labels exact weeks without rounding other dates', () => {
  expect([1, 7, 14, 365].map(describeInterval)).toEqual(['1 day', '1 week', '2 weeks', '365 days']);
});
