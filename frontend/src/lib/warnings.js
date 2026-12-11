// Turns the API's plan warnings into the text the banner shows. Pure — no React,
// no I/O. Unit-tested in warnings.test.js.

import { shortDate } from './dashboard';

function pluralize(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

// "3 concepts aren't planned before your CS 101 exam Jul 10." — the fix
// `reschedule` means the plan simply wasn't rebuilt; otherwise the work can't fit.
function itemText(assessment, fix) {
  const { conceptCount, courseName, type, date } = assessment;
  const concepts = pluralize(conceptCount, 'concept');
  const unplanned = fix?.action === 'reschedule';
  let verb = "won't fit";
  if (unplanned) verb = conceptCount === 1 ? "isn't planned" : "aren't planned";
  return `${concepts} ${verb} before your ${courseName} ${type} ${shortDate(date)}.`;
}

function adviceText(fix) {
  switch (fix?.action) {
    case 'reschedule':
      return 'Reschedule to fit them in.';
    case 'increase_hours':
      return `${fix.dailyHours} h/day would cover them.`;
    default:
      return "Adding hours alone won't fit them all. Add study days or focus on the most important concepts.";
  }
}

// `warnings` is `{ assessments, fix }` from the API. Returns `{ items, advice }`,
// or null when no assessment is affected.
export function warningLines(warnings) {
  const assessments = warnings?.assessments ?? [];
  if (assessments.length === 0) return null;
  return {
    items: assessments.map((a) => itemText(a, warnings.fix)),
    advice: adviceText(warnings.fix),
  };
}
