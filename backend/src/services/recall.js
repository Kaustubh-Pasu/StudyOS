const { addDays } = require('../lib/dates');

const RATINGS = ['again', 'hard', 'good', 'easy'];
const INITIAL_EASE = 2.5;
const EASE_CHANGE = { again: -0.2, hard: -0.15, good: 0, easy: 0.15 };

function nextInterval(rating, days, ease, reps) {
  const good = reps === 0 ? 1 : reps === 1 && days === 1 ? 3 : days * ease;
  switch (rating) {
    case 'again': return 1;
    case 'hard': return days * 1.2;
    case 'good': return good;
    case 'easy': return Math.max(good, days * ease * 1.3);
    default: throw new RangeError('Unknown recall rating.');
  }
}

// A lapse starts the short learning steps over. Ease changes affect the next
// review, so the interval on each button uses the ease the card has now.
function schedule(card, rating, today) {
  const { intervalDays = 0, ease = INITIAL_EASE, reps = 0, lapses = 0 } = card;
  const days = nextInterval(rating, Math.max(1, intervalDays), ease, reps);
  const interval = Math.min(365, Math.max(1, Math.round(days)));
  return {
    intervalDays: interval,
    dueOn: addDays(today, interval),
    ease: Math.max(1.3, Math.round((ease + EASE_CHANGE[rating]) * 100) / 100),
    reps: rating === 'again' ? 0 : reps + 1,
    lapses: rating === 'again' ? lapses + 1 : lapses,
  };
}

function describeInterval(days) {
  if (days === 1) return '1 day';
  if (days === 7) return '1 week';
  if (days % 7 === 0) return `${days / 7} weeks`;
  return `${days} days`;
}

function intervals(card, today) {
  return Object.fromEntries(RATINGS.map((rating) => [
    rating, describeInterval(schedule(card, rating, today).intervalDays),
  ]));
}

module.exports = { RATINGS, INITIAL_EASE, schedule, describeInterval, intervals };
