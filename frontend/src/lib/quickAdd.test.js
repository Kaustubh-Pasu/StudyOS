import { describe, it, expect } from 'vitest';
import { parseQuickAdd } from './quickAdd.js';

const TODAY = '2026-07-06'; // a Monday
const COURSES = [
  { id: 'bio', name: 'BIO 110' },
  { id: 'cs', name: 'CS 2114 Software Design' },
  { id: 'hist', name: 'History' },
];

function parse(text, today = TODAY) {
  return parseQuickAdd(text, { today, courses: COURSES });
}

describe('parseQuickAdd', () => {
  it('keeps plain text as the title', () => {
    expect(parse('Buy a notebook')).toEqual({
      title: 'Buy a notebook', dueOn: null, dueTime: null, courseId: null,
    });
  });

  it('reads today and tomorrow', () => {
    expect(parse('essay today')).toMatchObject({ title: 'essay', dueOn: TODAY });
    expect(parse('essay tomorrow')).toMatchObject({ title: 'essay', dueOn: '2026-07-07' });
    expect(parse('essay tmr')).toMatchObject({ title: 'essay', dueOn: '2026-07-07' });
  });

  it('reads the next weekday, and next fri a week later', () => {
    expect(parse('quiz fri')).toMatchObject({ title: 'quiz', dueOn: '2026-07-10' });
    expect(parse('quiz friday')).toMatchObject({ title: 'quiz', dueOn: '2026-07-10' });
    expect(parse('quiz next fri')).toMatchObject({ title: 'quiz', dueOn: '2026-07-17' });
    expect(parse('quiz monday')).toMatchObject({ title: 'quiz', dueOn: TODAY });
  });

  it('uses today when the weekday is today', () => {
    expect(parse('review monday')).toMatchObject({ title: 'review', dueOn: TODAY });
    expect(parse('review next monday')).toMatchObject({ title: 'review', dueOn: '2026-07-13' });
  });

  it('reads in N days', () => {
    expect(parse('lab in 3 days')).toMatchObject({ title: 'lab', dueOn: '2026-07-09' });
    expect(parse('lab in 1 day')).toMatchObject({ title: 'lab', dueOn: '2026-07-07' });
  });

  it('reads a month and day, using the next such date', () => {
    expect(parse('paper dec 30', '2026-12-29')).toMatchObject({ title: 'paper', dueOn: '2026-12-30' });
    expect(parse('paper dec 30', '2026-12-31')).toMatchObject({ title: 'paper', dueOn: '2027-12-30' });
    expect(parse('paper december 30')).toMatchObject({ title: 'paper', dueOn: '2026-12-30' });
    expect(parse('paper 12/30')).toMatchObject({ title: 'paper', dueOn: '2026-12-30' });
    expect(parse('paper 7/6')).toMatchObject({ title: 'paper', dueOn: TODAY });
  });

  it('reads times', () => {
    expect(parse('call 5pm')).toMatchObject({ title: 'call', dueOn: TODAY, dueTime: '17:00' });
    expect(parse('call 5:30pm')).toMatchObject({ title: 'call', dueTime: '17:30' });
    expect(parse('call 17:00')).toMatchObject({ title: 'call', dueTime: '17:00' });
    expect(parse('call at 5')).toMatchObject({ title: 'call', dueTime: '17:00' });
    expect(parse('call at 5pm')).toMatchObject({ title: 'call', dueTime: '17:00' });
    expect(parse('call 12am')).toMatchObject({ title: 'call', dueTime: '00:00' });
    expect(parse('call 12pm')).toMatchObject({ title: 'call', dueTime: '12:00' });
  });

  it('puts a time on today when no day was named', () => {
    expect(parse('standup 9am')).toMatchObject({ dueOn: TODAY, dueTime: '09:00' });
  });

  it('reads a course from a tag or a course code', () => {
    expect(parse('notes #bio')).toMatchObject({ title: 'notes', courseId: 'bio' });
    expect(parse('notes #BIO')).toMatchObject({ title: 'notes', courseId: 'bio' });
    expect(parse('homework CS 2114')).toMatchObject({ title: 'homework', courseId: 'cs' });
    expect(parse('homework cs2114')).toMatchObject({ title: 'homework', courseId: 'cs' });
  });

  it('reads several hints from one line', () => {
    expect(parse('essay draft fri 5pm #bio')).toEqual({
      title: 'essay draft', dueOn: '2026-07-10', dueTime: '17:00', courseId: 'bio',
    });
  });

  it('only takes words at a word boundary', () => {
    expect(parse('todayish notes')).toMatchObject({ title: 'todayish notes', dueOn: null });
    expect(parse('fridayish')).toMatchObject({ title: 'fridayish', dueOn: null });
  });

  it('does not treat ordinary numbers and month names as dates or times', () => {
    expect(parse('read chapter 5')).toEqual({
      title: 'read chapter 5', dueOn: null, dueTime: null, courseId: null,
    });
    expect(parse('may sales report')).toEqual({
      title: 'may sales report', dueOn: null, dueTime: null, courseId: null,
    });
    expect(parse('sat prep')).toEqual({
      title: 'sat prep', dueOn: null, dueTime: null, courseId: null,
    });
    expect(parse('quiz sat')).toMatchObject({ title: 'quiz', dueOn: '2026-07-11' });
  });

  it('never leaves the title empty', () => {
    expect(parse('tomorrow').title.length).toBeGreaterThan(0);
    expect(parse('5pm').title.length).toBeGreaterThan(0);
    expect(parse('#bio').title.length).toBeGreaterThan(0);
  });

  it('ignores a tag that matches no course, and leaves it in the title', () => {
    expect(parse('notes #chem')).toMatchObject({ title: 'notes #chem', courseId: null });
  });
});
