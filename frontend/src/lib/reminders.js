import { API_BASE } from './api';
import { toDateStr } from './dashboard';
import { joinNames, pluralize } from './format';

export const REMINDER_SETTINGS_KEY = 'studyos-reminders';
export const SENT_KEYS = {
  daily: 'studyos-reminder-sent-daily',
  evening: 'studyos-reminder-sent-evening',
};
const CLAIM_KEYS = {
  daily: 'studyos-reminder-claim-daily',
  evening: 'studyos-reminder-claim-evening',
};

export const DEFAULT_REMINDER_SETTINGS = {
  dailyEnabled: false,
  dailyTime: '09:00',
  eveningEnabled: false,
  eveningTime: '20:00',
};

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const CHECK_INTERVAL_MS = 60_000;
const CLAIM_TTL_MS = 30_000;
const TAB_ID = `${Math.random().toString(36).slice(2)}-${Date.now()}`;

let inProcessBusy = false;

export function isValidTime(value) {
  return typeof value === 'string' && TIME_PATTERN.test(value);
}

function safeStorageGet(key) {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeStorageSet(key, value) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeStorageRemove(key) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
  } catch {
    // ignore storage errors in restricted environments
  }
}

export function loadReminderSettings() {
  const raw = safeStorageGet(REMINDER_SETTINGS_KEY);
  if (!raw) return { ...DEFAULT_REMINDER_SETTINGS };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_REMINDER_SETTINGS };
    return {
      dailyEnabled: Boolean(parsed.dailyEnabled),
      dailyTime: isValidTime(parsed.dailyTime) ? parsed.dailyTime : DEFAULT_REMINDER_SETTINGS.dailyTime,
      eveningEnabled: Boolean(parsed.eveningEnabled),
      eveningTime: isValidTime(parsed.eveningTime) ? parsed.eveningTime : DEFAULT_REMINDER_SETTINGS.eveningTime,
    };
  } catch {
    return { ...DEFAULT_REMINDER_SETTINGS };
  }
}

export function saveReminderSettings(settings) {
  const normalized = {
    dailyEnabled: Boolean(settings.dailyEnabled),
    dailyTime: isValidTime(settings.dailyTime) ? settings.dailyTime : DEFAULT_REMINDER_SETTINGS.dailyTime,
    eveningEnabled: Boolean(settings.eveningEnabled),
    eveningTime: isValidTime(settings.eveningTime) ? settings.eveningTime : DEFAULT_REMINDER_SETTINGS.eveningTime,
  };
  safeStorageSet(REMINDER_SETTINGS_KEY, JSON.stringify(normalized));
  return normalized;
}

export function clearSentToday(kind) {
  if (SENT_KEYS[kind]) safeStorageRemove(SENT_KEYS[kind]);
}

export function notificationsSupported() {
  return typeof Notification !== 'undefined';
}

export function formatHHMM(date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function wasSentToday(kind, today) {
  return safeStorageGet(SENT_KEYS[kind]) === today;
}

// Synchronous localStorage claim prevents two tabs from racing through async fetches
// at the same minute even in environments without navigator.locks.
function claimSlot(kind, today) {
  if (wasSentToday(kind, today)) return false;
  const raw = safeStorageGet(CLAIM_KEYS[kind]);
  if (raw) {
    try {
      const existing = JSON.parse(raw);
      if (existing.today === today && Date.now() - existing.at < CLAIM_TTL_MS) {
        return false;
      }
    } catch {
      // overwrite malformed claim
    }
  }
  const token = `${TAB_ID}:${Date.now()}`;
  safeStorageSet(CLAIM_KEYS[kind], JSON.stringify({ today, token, at: Date.now() }));
  return safeStorageGet(CLAIM_KEYS[kind])?.includes(token) ?? false;
}

function releaseClaim(kind) {
  safeStorageRemove(CLAIM_KEYS[kind]);
}

async function fetchJSONOrNull(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchWorkLeft(today) {
  const [schedule, queue, todos] = await Promise.all([
    fetchJSONOrNull(`${API_BASE}/schedule`),
    fetchJSONOrNull(`${API_BASE}/cards/queue?today=${encodeURIComponent(today)}`),
    fetchJSONOrNull(`${API_BASE}/todos?today=${encodeURIComponent(today)}`),
  ]);

  let topicsLeft = null;
  if (schedule && typeof schedule === 'object' && !Array.isArray(schedule)) {
    topicsLeft = Object.entries(schedule)
      .filter(([date]) => date <= today)
      .flatMap(([, tasks]) => (Array.isArray(tasks) ? tasks : []))
      .filter((task) => !task.completed).length;
  }

  let recallDue = null;
  if (queue && typeof queue === 'object' && !Array.isArray(queue)) {
    if (typeof queue.due === 'number') recallDue = queue.due;
    else if (Array.isArray(queue.cards)) recallDue = queue.cards.length;
  }

  let todosLeft = null;
  if (Array.isArray(todos)) {
    todosLeft = todos.filter((t) => !t.doneOn && (!t.dueOn || t.dueOn <= today)).length;
  }

  return { topicsLeft, recallDue, todosLeft };
}

export function describeWorkLeft({ topicsLeft, recallDue, todosLeft }) {
  const parts = [];
  if (typeof topicsLeft === 'number' && topicsLeft > 0) parts.push(pluralize(topicsLeft, 'topic'));
  if (typeof recallDue === 'number' && recallDue > 0) parts.push(`${recallDue} to recall`);
  if (typeof todosLeft === 'number' && todosLeft > 0) parts.push(pluralize(todosLeft, 'to-do'));
  const allFailed = topicsLeft === null && recallDue === null && todosLeft === null;
  return { parts, hasWork: parts.length > 0, allFailed };
}

export function buildNotificationContent(kind, work) {
  const { parts, hasWork, allFailed } = describeWorkLeft(work);
  if (kind === 'evening') {
    if (!hasWork) return null;
    return {
      title: 'StudyOS — Evening check-in',
      body: `Still left today: ${joinNames(parts)}.`,
    };
  }
  if (hasWork) {
    return {
      title: 'StudyOS — Daily study reminder',
      body: `Left today: ${joinNames(parts)}.`,
    };
  }
  if (allFailed) {
    return {
      title: 'StudyOS — Daily study reminder',
      body: 'Time to study. Open StudyOS to check your plan.',
    };
  }
  return {
    title: 'StudyOS — Daily study reminder',
    body: 'Nothing left for today. You are all caught up.',
  };
}

export async function showBrowserNotification(title, body, tag) {
  if (!notificationsSupported() || Notification.permission !== 'granted') return false;
  const options = { body, icon: '/icon-192.png', tag };
  try {
    const note = new Notification(title, options);
    note.onclick = () => {
      if (typeof window !== 'undefined' && window.focus) window.focus();
      note.close?.();
    };
    return true;
  } catch {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker?.ready) {
      try {
        const reg = await navigator.serviceWorker.ready;
        if (reg?.showNotification) {
          await reg.showNotification(title, options);
          return true;
        }
      } catch {
        return false;
      }
    }
    return false;
  }
}

async function runReminderCheck(now) {
  if (!notificationsSupported() || Notification.permission !== 'granted') return;

  const settings = loadReminderSettings();
  const today = toDateStr(now);
  const hhmm = formatHHMM(now);

  const dueKinds = [];
  if (settings.dailyEnabled && isValidTime(settings.dailyTime) && hhmm >= settings.dailyTime && !wasSentToday('daily', today)) {
    dueKinds.push('daily');
  }
  if (settings.eveningEnabled && isValidTime(settings.eveningTime) && hhmm >= settings.eveningTime && !wasSentToday('evening', today)) {
    dueKinds.push('evening');
  }
  if (dueKinds.length === 0) return;

  const claimed = dueKinds.filter((kind) => claimSlot(kind, today));
  if (claimed.length === 0) return;

  try {
    const work = await fetchWorkLeft(today);
    for (const kind of claimed) {
      if (wasSentToday(kind, today)) continue;
      const content = buildNotificationContent(kind, work);
      if (!content) continue;
      const shown = await showBrowserNotification(content.title, content.body, `studyos-${kind}`);
      if (shown) safeStorageSet(SENT_KEYS[kind], today);
    }
  } finally {
    for (const kind of claimed) releaseClaim(kind);
  }
}

export async function checkReminders(now = new Date()) {
  if (inProcessBusy) return;
  inProcessBusy = true;
  try {
    if (typeof navigator !== 'undefined' && navigator.locks?.request) {
      await navigator.locks.request('studyos-reminders', { ifAvailable: true }, async (lock) => {
        if (!lock) return;
        await runReminderCheck(now);
      });
    } else {
      await runReminderCheck(now);
    }
  } finally {
    inProcessBusy = false;
  }
}

// Starts the periodic reminder check and returns a cleanup function.
export function startReminders() {
  if (typeof window === 'undefined') return () => {};
  checkReminders();
  const timer = window.setInterval(() => {
    checkReminders();
  }, CHECK_INTERVAL_MS);
  const onVisible = () => {
    if (document.visibilityState === 'visible') checkReminders();
  };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
