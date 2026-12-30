import { useEffect, useState } from 'react';
import { toDateStr } from './dashboard';

// The browser's local date as YYYY-MM-DD. Sent as `today` on every request that
// depends on the date, so the server never guesses the user's timezone.
export function localToday() {
  return toDateStr(new Date());
}

function untilMidnight() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now;
}

// localToday() for a screen that stays open past midnight.
export function useToday() {
  const [today, setToday] = useState(localToday);
  useEffect(() => {
    const check = () => setToday(localToday());
    // A sleeping computer runs the timer late, so coming back to the tab checks too.
    const timeout = setTimeout(check, untilMidnight() + 50);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [today]);
  return today;
}
