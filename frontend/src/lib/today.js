import { toDateStr } from './dashboard';

// The browser's local date as YYYY-MM-DD. Sent as `today` on every request that
// depends on the date, so the server never guesses the user's timezone.
export function localToday() {
  return toDateStr(new Date());
}
