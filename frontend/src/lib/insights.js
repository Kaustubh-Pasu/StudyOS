import { formatMinutes, pluralize } from './format';

export function studyTime(seconds) {
  if (seconds > 0 && seconds < 60) return `${seconds} sec`;
  return formatMinutes(Math.round(seconds / 60));
}

export function describePace({ ratio, topics }) {
  if (ratio === null) {
    const remaining = pluralize(3 - topics, 'more topic');
    return `Finish ${remaining} with at least 5 minutes recorded on each to compare your time with the plan.`;
  }
  const difference = Math.round(Math.abs(ratio - 1) * 100);
  const comparison = difference === 0
    ? 'about as long as planned'
    : `${difference}% ${ratio > 1 ? 'longer' : 'less time'} than planned`;
  return `Your ${topics} timed topics took ${comparison}.`;
}

// A day with only reviews or finished topics still earns a mark.
export function activityLevel({ seconds, topics, reviews }) {
  if (seconds >= 120 * 60) return 4;
  if (seconds >= 60 * 60) return 3;
  if (seconds >= 30 * 60) return 2;
  return seconds || topics || reviews ? 1 : 0;
}

// Dates run down each column. Crossing a week boundary with the day keys
// moves to the next column, even when the chart wraps on a phone.
export function moveDay(index, key, length) {
  const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  if (!Object.hasOwn(step, key)) return null;
  const next = index + step[key];
  return next < 0 || next >= length ? index : next;
}
