import { describe, it, expect } from 'vitest';
import { describeStatus, describeStudyTime, mergeDraft } from './topic';

const TODAY = '2026-07-06'; // a Monday

describe('describeStatus', () => {
  it.each([
    [{ status: 'unplanned', plannedOn: null, finishedOn: null }, 'Not planned yet'],
    [{ status: 'planned', plannedOn: TODAY }, 'Planned for today'],
    [{ status: 'planned', plannedOn: '2026-07-08' }, 'Planned for Wed, Jul 8'],
    [{ status: 'planned', plannedOn: '2027-01-04' }, 'Planned for Mon, Jan 4, 2027'],
    [{ status: 'planned', plannedOn: '2026-07-03' }, 'Was planned for Fri, Jul 3'],
    [{ status: 'finished', plannedOn: '2026-07-08', finishedOn: TODAY }, 'Finished today'],
    [{ status: 'finished', plannedOn: TODAY, finishedOn: '2026-07-04' }, 'Finished Sat, Jul 4'],
  ])('describes %o', (topic, text) => {
    expect(describeStatus(topic, TODAY)).toBe(text);
  });
});

describe('describeStudyTime', () => {
  it('compares the time studied with the plan, and stops at 100%', () => {
    expect(describeStudyTime({ secondsStudied: 0, minutes: 60 })).toEqual({ text: '0 min of 1 h', percent: 0 });
    expect(describeStudyTime({ secondsStudied: 2700, minutes: 90 })).toEqual({ text: '45 min of 1 h 30 min', percent: 50 });
    expect(describeStudyTime({ secondsStudied: 9000, minutes: 60 })).toEqual({ text: '2 h 30 min of 1 h', percent: 100 });
  });
});

describe('mergeDraft', () => {
  it('uses what is stored when there is no other text', () => {
    expect(mergeDraft('a', null)).toBe('a');
    expect(mergeDraft('a', { text: 'a', base: '' })).toBe('a');
  });

  it('uses the draft when nothing else changed the notes, also when it empties them', () => {
    expect(mergeDraft('a', { text: 'ab', base: 'a' })).toBe('ab');
    expect(mergeDraft('a', { text: '', base: 'a' })).toBe('');
  });

  it('keeps both when the notes changed elsewhere, without repeating anything', () => {
    expect(mergeDraft('new', { text: 'mine', base: 'old' })).toBe('new\n\nmine');
    expect(mergeDraft('old, saved', { text: 'old, saved and more', base: 'old' })).toBe('old, saved and more');
  });
});
