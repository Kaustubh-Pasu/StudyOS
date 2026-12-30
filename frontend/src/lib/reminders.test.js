// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  checkReminders,
  loadReminderSettings,
  saveReminderSettings,
  startReminders,
  REMINDER_SETTINGS_KEY,
} from './reminders';

function makeNotificationMock(permission = 'granted') {
  const instances = [];
  function MockNotification(title, options) {
    this.title = title;
    this.options = options;
    this.close = vi.fn();
    instances.push(this);
  }
  MockNotification.permission = permission;
  MockNotification.requestPermission = vi.fn(async () => permission);
  return { MockNotification, instances };
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('reminders settings storage', () => {
  it('returns defaults when empty or malformed', () => {
    expect(loadReminderSettings()).toEqual({
      dailyEnabled: false,
      dailyTime: '09:00',
      eveningEnabled: false,
      eveningTime: '20:00',
    });
    localStorage.setItem(REMINDER_SETTINGS_KEY, '{broken');
    expect(loadReminderSettings().dailyTime).toBe('09:00');
  });

  it('normalizes invalid time strings when saving', () => {
    const saved = saveReminderSettings({
      dailyEnabled: true,
      dailyTime: '99:99',
      eveningEnabled: true,
      eveningTime: '21:15',
    });
    expect(saved.dailyTime).toBe('09:00');
    expect(saved.eveningTime).toBe('21:15');
    expect(loadReminderSettings()).toEqual(saved);
  });
});

describe('checkReminders and startReminders', () => {
  it('summarizes work left from schedule, recall queue and todos, omitting failed endpoints', async () => {
    const { MockNotification, instances } = makeNotificationMock('granted');
    vi.stubGlobal('Notification', MockNotification);

    saveReminderSettings({
      dailyEnabled: true,
      dailyTime: '09:00',
      eveningEnabled: false,
      eveningTime: '20:00',
    });

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.endsWith('/schedule')) {
        return {
          ok: true,
          json: async () => ({
            '2026-07-06': [
              { id: '1', completed: false },
              { id: '2', completed: true },
              { id: '3', completed: false },
            ],
          }),
        };
      }
      if (url.includes('/cards/queue')) {
        // Simulates endpoint unavailable (e.g. 500 or network fail): omitted cleanly.
        return { ok: false, status: 500 };
      }
      if (url.includes('/todos')) {
        return {
          ok: true,
          json: async () => [
            { id: 'a', dueOn: '2026-07-06', doneOn: null },
            { id: 'b', dueOn: '2026-07-10', doneOn: null }, // future: not left today
            { id: 'c', dueOn: '2026-07-06', doneOn: '2026-07-06' }, // already done
          ],
        };
      }
      throw new Error('unexpected');
    }));

    await checkReminders(new Date(2026, 6, 6, 9, 5));

    expect(instances).toHaveLength(1);
    expect(instances[0].title).toBe('StudyOS — Daily study reminder');
    expect(instances[0].options.body).toBe('Left today: 2 topics and 1 to-do.');
  });

  it('counts unfinished topics from earlier days as well as today', async () => {
    const { MockNotification, instances } = makeNotificationMock('granted');
    vi.stubGlobal('Notification', MockNotification);

    saveReminderSettings({
      dailyEnabled: true,
      dailyTime: '09:00',
      eveningEnabled: false,
      eveningTime: '20:00',
    });

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.endsWith('/schedule')) {
        return {
          ok: true,
          json: async () => ({
            '2026-07-05': [
              { id: 'late', completed: false },
              { id: 'done', completed: true },
            ],
            '2026-07-06': [{ id: 'today', completed: false }],
            '2026-07-07': [{ id: 'later', completed: false }],
          }),
        };
      }
      if (url.includes('/cards/queue')) {
        return { ok: true, json: async () => ({ due: 0, cards: [] }) };
      }
      if (url.includes('/todos')) {
        return { ok: true, json: async () => [] };
      }
      throw new Error('unexpected');
    }));

    await checkReminders(new Date(2026, 6, 6, 9, 5));

    expect(instances).toHaveLength(1);
    expect(instances[0].options.body).toBe('Left today: 2 topics.');
  });

  it('sends each reminder at most once per day even across multiple concurrent checks', async () => {
    const { MockNotification, instances } = makeNotificationMock('granted');
    vi.stubGlobal('Notification', MockNotification);

    saveReminderSettings({
      dailyEnabled: true,
      dailyTime: '09:00',
      eveningEnabled: false,
      eveningTime: '20:00',
    });

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.includes('/cards/queue')) {
        return { ok: true, json: async () => ({ due: 4, cards: [] }) };
      }
      return { ok: false, status: 404 };
    }));

    const morning = new Date(2026, 6, 6, 9, 10);
    await Promise.all([checkReminders(morning), checkReminders(morning)]);
    await checkReminders(new Date(2026, 6, 6, 11, 0));

    expect(instances).toHaveLength(1);
    expect(instances[0].options.body).toBe('Left today: 4 to recall.');

    // Next day sends again.
    await checkReminders(new Date(2026, 6, 7, 9, 0));
    expect(instances).toHaveLength(2);
  });

  it('does not mark a reminder as sent when it could not be shown', async () => {
    const instances = [];
    function FailingNotification() {
      throw new Error('blocked');
    }
    FailingNotification.permission = 'granted';
    vi.stubGlobal('Notification', FailingNotification);

    saveReminderSettings({
      dailyEnabled: true,
      dailyTime: '09:00',
      eveningEnabled: false,
      eveningTime: '20:00',
    });

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.includes('/cards/queue')) {
        return { ok: true, json: async () => ({ due: 1, cards: [] }) };
      }
      return { ok: false, status: 404 };
    }));

    await checkReminders(new Date(2026, 6, 6, 9, 10));
    expect(instances).toHaveLength(0);

    const { MockNotification, instances: shown } = makeNotificationMock('granted');
    vi.stubGlobal('Notification', MockNotification);
    await checkReminders(new Date(2026, 6, 6, 9, 11));
    expect(shown).toHaveLength(1);
  });

  it('sends evening reminder only when work is left', async () => {
    const { MockNotification, instances } = makeNotificationMock('granted');
    vi.stubGlobal('Notification', MockNotification);

    saveReminderSettings({
      dailyEnabled: false,
      dailyTime: '09:00',
      eveningEnabled: true,
      eveningTime: '20:00',
    });

    let todos = [];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.endsWith('/schedule')) {
        return { ok: true, json: async () => ({ '2026-07-06': [{ id: '1', completed: true }] }) };
      }
      if (url.includes('/cards/queue')) {
        return { ok: true, json: async () => ({ due: 0, cards: [] }) };
      }
      if (url.includes('/todos')) {
        return { ok: true, json: async () => todos };
      }
      return { ok: false };
    }));

    await checkReminders(new Date(2026, 6, 6, 20, 0));
    expect(instances).toHaveLength(0);

    todos = [{ id: 't1', dueOn: null, doneOn: null }];
    await checkReminders(new Date(2026, 6, 6, 20, 5));
    expect(instances).toHaveLength(1);
    expect(instances[0].title).toBe('StudyOS — Evening check-in');
    expect(instances[0].options.body).toBe('Still left today: 1 to-do.');
  });

  it('runs on a timer from startReminders and cleans up on stop', async () => {
    const { MockNotification, instances } = makeNotificationMock('granted');
    vi.stubGlobal('Notification', MockNotification);
    vi.setSystemTime(new Date(2026, 6, 6, 8, 59));

    saveReminderSettings({
      dailyEnabled: true,
      dailyTime: '09:00',
      eveningEnabled: false,
      eveningTime: '20:00',
    });

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));

    const stop = startReminders();
    await vi.advanceTimersByTimeAsync(0);
    expect(instances).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(instances).toHaveLength(1);
    expect(instances[0].options.body).toBe('Time to study. Open StudyOS to check your plan.');

    stop();
  });
});
