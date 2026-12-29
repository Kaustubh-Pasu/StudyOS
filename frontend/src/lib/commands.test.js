// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  SCREENS,
  GO_TO,
  fuzzyScore,
  isTypingTarget,
  isDialogOpen,
  todoHint,
  paletteItems,
} from './commands';

const TOPICS = [
  { id: 't1', name: 'Sorting', courseId: 'c1', courseName: 'CS 101', status: 'planned' },
  { id: 't2', name: 'Quicksort', courseId: 'c1', courseName: 'CS 101', status: 'planned' },
  { id: 't3', name: 'Photosynthesis', courseId: 'c2', courseName: 'BIO 110', status: 'finished' },
];

const COURSES = [
  { id: 'c1', name: 'CS 101' },
  { id: 'c2', name: 'BIO 110' },
];

describe('SCREENS', () => {
  it('lists the screens the spec names, with Today for the dashboard', () => {
    expect(SCREENS.map((screen) => screen.id)).toEqual([
      'dashboard', 'schedule', 'recall', 'courses', 'progress', 'settings',
    ]);
    expect(SCREENS.find((screen) => screen.id === 'dashboard').label).toBe('Today');
  });
});

describe('GO_TO', () => {
  it('maps g then a letter to a screen', () => {
    expect(GO_TO).toEqual({
      t: 'dashboard',
      s: 'schedule',
      r: 'recall',
      c: 'courses',
      p: 'progress',
    });
  });
});

describe('fuzzyScore', () => {
  it('gives nothing when the query is missing from the text', () => {
    expect(fuzzyScore('xyz', 'Sorting')).toBe(0);
  });

  it('ranks an exact name above a name that only contains the query', () => {
    expect(fuzzyScore('sort', 'Sort')).toBeGreaterThan(fuzzyScore('sort', 'Sorting'));
    expect(fuzzyScore('sort', 'Sorting')).toBeGreaterThan(fuzzyScore('sort', 'Quicksort'));
  });

  it('matches letters in order even when they are not next to each other', () => {
    expect(fuzzyScore('srt', 'Sorting')).toBeGreaterThan(0);
  });

  it('ignores capitals and extra spaces', () => {
    expect(fuzzyScore('  SORT ', 'sorting')).toBeGreaterThan(0);
  });
});

describe('isTypingTarget', () => {
  it('is true for a text field and false for a button', () => {
    const input = document.createElement('input');
    const button = document.createElement('button');
    expect(isTypingTarget(input)).toBe(true);
    expect(isTypingTarget(button)).toBe(false);
  });

  it('is true for a textarea, a select and a contenteditable region', () => {
    const textarea = document.createElement('textarea');
    const select = document.createElement('select');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    expect(isTypingTarget(textarea)).toBe(true);
    expect(isTypingTarget(select)).toBe(true);
    expect(isTypingTarget(editable)).toBe(true);
  });
});

describe('isDialogOpen', () => {
  it('is true when a modal dialog is in the page', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    document.body.append(dialog);
    expect(isDialogOpen()).toBe(true);
    dialog.remove();
    expect(isDialogOpen()).toBe(false);
  });
});

describe('todoHint', () => {
  it('names the day and the course the parser understood', () => {
    expect(todoHint(
      { title: 'essay', dueOn: '2026-07-07', dueTime: '17:00', courseId: 'c2' },
      { today: '2026-07-06', courses: COURSES },
    )).toBe('Tomorrow at 17:00 · BIO 110');
  });

  it('says when nothing extra was understood', () => {
    expect(todoHint(
      { title: 'essay', dueOn: null, dueTime: null, courseId: null },
      { today: '2026-07-06', courses: COURSES },
    )).toBe('No day or course');
  });
});

describe('paletteItems', () => {
  it('lists screens and actions when nothing is typed', () => {
    const items = paletteItems({ query: '', topics: TOPICS, courses: COURSES, today: '2026-07-06' });
    expect(items.some((item) => item.kind === 'screen' && item.id === 'dashboard')).toBe(true);
    expect(items.some((item) => item.kind === 'action' && item.id === 'add-course')).toBe(true);
    expect(items.some((item) => item.kind === 'action' && item.id === 'replan')).toBe(true);
    expect(items.some((item) => item.kind === 'action' && item.id === 'focus')).toBe(true);
    expect(items.some((item) => item.kind === 'todo')).toBe(false);
    expect(items.some((item) => item.kind === 'topic')).toBe(false);
  });

  it('finds a screen by the name the spec uses', () => {
    const items = paletteItems({ query: 'dashboard', topics: [], courses: [], today: '2026-07-06' });
    expect(items[0]).toMatchObject({ kind: 'screen', id: 'dashboard', label: 'Today' });
  });

  it('ranks topics so a closer name comes first', () => {
    const items = paletteItems({ query: 'sort', topics: TOPICS, courses: COURSES, today: '2026-07-06' });
    const topics = items.filter((item) => item.kind === 'topic');
    expect(topics.map((item) => item.id)).toEqual(['t1', 't2']);
    expect(topics[0].courseName).toBe('CS 101');
  });

  it('ends with an add to-do row for any typed text', () => {
    const items = paletteItems({
      query: 'essay draft fri',
      topics: TOPICS,
      courses: COURSES,
      today: '2026-07-06',
    });
    const last = items.at(-1);
    expect(last.kind).toBe('todo');
    expect(last.label).toBe('Add to-do "essay draft fri"');
  });

  it('puts the to-do first when nothing contains the typed text', () => {
    const topics = [{ id: 't9', name: 'Equilibrium shifts and yields', courseId: 'c1', courseName: 'CHEM 1035' }];
    const items = paletteItems({ query: 'quiz', topics: [...topics, ...TOPICS], courses: COURSES, today: '2026-07-06' });
    expect(items[0].kind).toBe('todo');
  });

  it('lists topics to start a timer for when picking a focus topic', () => {
    const items = paletteItems({
      query: 'photo',
      topics: TOPICS,
      courses: COURSES,
      today: '2026-07-06',
      pickingFocus: true,
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'focus', id: 't3', label: 'Photosynthesis' });
  });
});
