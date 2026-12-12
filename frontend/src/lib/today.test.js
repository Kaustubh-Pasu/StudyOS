import { describe, it, expect, vi, afterEach } from 'vitest';
import { localToday } from './today';

const originalTZ = process.env.TZ;

afterEach(() => {
  vi.useRealTimers();
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

describe('localToday', () => {
  it('uses the local date', () => {
    process.env.TZ = 'America/New_York';
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-07T01:00:00Z'));

    expect(localToday()).toBe('2026-07-06');
  });
});
