import { describe, it, expect } from 'vitest';
import {
  MAX_SECONDS,
  changeMode,
  describeTimer,
  formatClock,
  newTimer,
  pauseTimer,
  resumeTimer,
  settle,
  toSession,
  untilNextSecond,
} from './focusClock';

const TASK = { id: 't1', conceptName: 'Arrays', courseId: 'c1', courseName: 'CS 101', minutes: 45 };
const START = new Date('2026-07-06T23:50:00').getTime();
const at = (minutes, seconds = 0) => START + (minutes * 60 + seconds) * 1000;
const begin = (mode, task = TASK) => newTimer(task, mode, START);
const see = (timer, now) => describeTimer(settle(timer, now), now);

describe('counting up', () => {
  it('takes the time from the clock, however long nobody looked', () => {
    expect(see(begin('up'), at(90, 5))).toMatchObject({
      elapsedSeconds: 5405, running: true, phase: 'focus', secondsLeft: null,
    });
  });

  it('leaves pauses out', () => {
    const paused = pauseTimer(begin('up'), at(10));
    expect(see(paused, at(60))).toMatchObject({ elapsedSeconds: 600, running: false });
    expect(see(resumeTimer(paused, at(60)), at(65)).elapsedSeconds).toBe(900);
  });

  it('never goes below zero when the clock is set back', () => {
    expect(see(begin('up'), at(-30)).elapsedSeconds).toBe(0);
  });

  it('stops at the longest session there can be', () => {
    const full = settle(begin('up'), at(60 * 20));
    expect(describeTimer(full, at(60 * 20))).toMatchObject({ elapsedSeconds: MAX_SECONDS, running: false, full: true });
    expect(resumeTimer(full, at(60 * 21))).toBe(full);
  });

  it('fills the ring over the planned time, or over an hour', () => {
    expect(see(begin('up'), at(9)).progress).toBeCloseTo(0.2);
    expect(see(begin('up'), at(100)).progress).toBe(1);
    expect(see(begin('up', { ...TASK, minutes: undefined }), at(75)).progress).toBeCloseTo(0.25);
  });
});

describe('intervals', () => {
  it('counts a round down', () => {
    const shown = see(begin('25/5'), at(5));
    expect(shown).toMatchObject({ secondsLeft: 1200, round: 1, phase: 'focus' });
    expect(shown.progress).toBeCloseTo(0.2);
  });

  it('starts the break when the round ended, even when noticed later', () => {
    expect(see(begin('25/5'), at(27))).toMatchObject({
      phase: 'break', elapsedSeconds: 1500, running: false, secondsLeft: 180, round: 2,
    });
  });

  it('waits after the break instead of counting time nobody studied', () => {
    expect(see(begin('50/10'), at(300))).toMatchObject({
      phase: 'ready', elapsedSeconds: 3000, running: false, secondsLeft: 3000, round: 2,
    });
  });

  it('starts a full round after the break, or after skipping it', () => {
    const onBreak = settle(begin('25/5'), at(26));
    const next = resumeTimer(onBreak, at(26));
    expect(see(next, at(36))).toMatchObject({ phase: 'focus', secondsLeft: 900, elapsedSeconds: 2100, round: 2 });
    expect(see(next, at(52))).toMatchObject({ phase: 'break', elapsedSeconds: 3000, round: 3 });
  });

  it('keeps the rest of a round over a pause', () => {
    const resumed = resumeTimer(pauseTimer(begin('25/5'), at(20)), at(60));
    expect(see(resumed, at(62)).secondsLeft).toBe(180);
    expect(see(resumed, at(66))).toMatchObject({ phase: 'break', secondsLeft: 240 });
  });

  it('is not changed by a pause during the break', () => {
    const onBreak = settle(begin('25/5'), at(26));
    expect(pauseTimer(onBreak, at(26))).toEqual(onBreak);
  });

  it('returns the same timer when nothing ended', () => {
    const timer = begin('25/5');
    expect(settle(timer, at(24, 59))).toBe(timer);
  });
});

describe('changing the mode', () => {
  it('keeps the time and starts a new round', () => {
    const changed = changeMode(begin('up'), '25/5', at(40));
    expect(see(changed, at(45))).toMatchObject({ elapsedSeconds: 2700, secondsLeft: 1200, running: true });
  });

  it('ends a break and waits', () => {
    const changed = changeMode(settle(begin('25/5'), at(26)), 'up', at(26));
    expect(see(changed, at(40))).toMatchObject({ phase: 'focus', running: false, elapsedSeconds: 1500 });
  });
});

describe('untilNextSecond', () => {
  it('is the time until the clock on screen changes', () => {
    expect(untilNextSecond(begin('up'), START + 1300)).toBe(700);
    expect(untilNextSecond(settle(begin('25/5'), at(26)), at(26) + 100)).toBe(900);
  });

  it('is null while the time stands still', () => {
    expect(untilNextSecond(pauseTimer(begin('up'), at(1)), at(2))).toBeNull();
    expect(untilNextSecond(settle(begin('25/5'), at(60)), at(60))).toBeNull();
  });
});

describe('toSession', () => {
  it('counts for the day it was started', () => {
    expect(toSession(begin('up'), at(30))).toEqual({
      task: TASK, startedAt: new Date(START).toISOString(), seconds: 1800, studiedOn: '2026-07-06',
    });
  });

  it('leaves the break out', () => {
    expect(toSession(begin('25/5'), at(29)).seconds).toBe(1500);
  });
});

describe('formatClock', () => {
  it.each([[0, '0:00'], [65, '1:05'], [3599, '59:59'], [3725, '1:02:05']])('shows %i as %s', (seconds, text) => {
    expect(formatClock(seconds)).toBe(text);
  });
});
