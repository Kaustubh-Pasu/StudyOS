import { describe, it, expect } from 'vitest';
import { addConcept, addDate, addModule, isDirty, toDraft, toRequest, updateDate, updateModule } from './outline';
import {
  applySuggestions,
  choiceProblems,
  chosenCount,
  dateModules,
  initialChoices,
  isConceptUsed,
  isNamedDifferently,
  moduleOptions,
} from './suggestions';

const COURSE = {
  name: 'CS 1',
  version: 'v1',
  modules: [
    { id: 'm1', name: 'Recursion', concepts: [{ id: 'c1', name: 'Base cases', difficulty: 2 }] },
    { id: 'm2', name: 'Trees', concepts: [{ id: 'c2', name: 'Review', difficulty: 4 }] },
  ],
  dates: [
    { id: 'D1', type: 'midterm', date: '2027-02-10', description: 'Weeks 1–5', modules: ['m1'] },
    { id: 'D3', type: 'final', date: 'TBD', description: '', modules: ['m1', 'm2'] },
  ],
  finishedIds: ['c1'],
};

const NOTHING = { fileNames: ['week5.pdf'], matched: [], modules: [], concepts: [], dates: [], matchedDates: [] };

// One of everything, in the shape of the API contract's example.
const EVERYTHING = {
  fileNames: ['week5.pdf'],
  matched: [{ name: 'Stop conditions', concept: 'c1' }],
  modules: [{ key: 'add-1', name: 'Graphs' }],
  concepts: [
    { module: 'm1', name: 'Memoization', difficulty: 4, alsoIn: null },
    { module: 'add-1', name: 'Paths', difficulty: 3, alsoIn: null },
    { module: 'add-1', name: 'Review', difficulty: 2, alsoIn: 'm2' },
  ],
  dates: [
    { kind: 'conflict', key: 'D1', date: '2027-02-17', type: 'midterm', description: 'Midterm', typeDiffers: false },
    { kind: 'fill', key: 'D3', date: '2027-05-08', modules: ['m1'], type: 'final', description: '', typeDiffers: false },
    { kind: 'new', type: 'quiz', date: null, description: 'Quiz 4', modules: ['add-1'], sameDayAs: null },
    { kind: 'new', type: 'midterm', date: '2027-02-10', description: 'Essay', modules: ['m1'], sameDayAs: 'D1' },
  ],
  matchedDates: [],
};

const fill = (modules, date = '2027-05-08') => ({
  kind: 'fill', key: 'D3', date, modules, type: 'final', description: '', typeDiffers: false,
});
const newDate = (modules) => ({
  kind: 'new', type: 'quiz', date: '2027-03-01', description: 'Quiz 4', modules, sameDayAs: null,
});
const suggest = (parts) => ({ ...NOTHING, ...parts });
const apply = (draft, suggestions, change = (c) => c) =>
  applySuggestions(draft, suggestions, change(initialChoices(suggestions)));
// Choices with one date choice changed.
const withDate = (choices, index, changes) => ({
  ...choices,
  dates: choices.dates.map((d, i) => (i === index ? { ...d, ...changes } : d)),
});

describe('initial choices', () => {
  it('tick everything that is new and certain, and keep your own dates', () => {
    const choices = initialChoices(EVERYTHING);
    expect(choices.modules).toEqual([true]);
    expect(choices.concepts).toEqual([true, true, false]);
    expect(choices.dates.map((d) => d.use)).toEqual([false, true, true, false]);
    expect(chosenCount(EVERYTHING, choices)).toBe(5);
  });

  it('leave a missing date alone when the file gives another type', () => {
    const suggestions = suggest({
      dates: [{ ...fill(['m1', 'm2']), type: 'quiz', description: 'Quiz 4', typeDiffers: true }],
    });
    expect(initialChoices(suggestions).dates[0].use).toBe(false);
    const ticked = withDate(initialChoices(suggestions), 0, { use: true });
    // Ticking it dates the student's final, which keeps its own type and description.
    expect(applySuggestions(toDraft(COURSE), suggestions, ticked).dates[1])
      .toMatchObject({ key: 'D3', type: 'final', description: '', date: '2027-05-08' });
  });

  it('add what is ticked, with the file name', () => {
    const draft = toDraft(COURSE);
    const body = toRequest(apply(draft, EVERYTHING), 'v1', '2026-12-13');
    expect(body.modules.map((m) => [m.name, m.concepts.map((c) => c.name)])).toEqual([
      ['Recursion', ['Base cases', 'Memoization']],
      ['Trees', ['Review']],
      ['Graphs', ['Paths']],
    ]);
    const graphs = body.modules[2].key;
    expect(body.dates).toEqual([
      COURSE.dates[0],
      { ...COURSE.dates[1], modules: ['m2'] },
      expect.objectContaining({ type: 'final', date: '2027-05-08', modules: ['m1'] }),
      expect.objectContaining({ type: 'quiz', date: null, description: 'Quiz 4', modules: [graphs] }),
    ]);
    expect(body.removedConcepts).toEqual([]);
    expect(body.removedDates).toEqual([]);
    expect(body.newFiles).toEqual(['week5.pdf']);
    expect(draft).toEqual(toDraft(COURSE));
  });
});

describe('adding to the draft', () => {
  it('a file that dates the final for every module also covers the new module', () => {
    const draft = toDraft({ ...COURSE, dates: [COURSE.dates[1]] });
    const next = apply(draft, suggest({
      modules: [{ key: 'add-1', name: 'Graphs' }],
      dates: [fill(['m1', 'm2'])],
    }));
    expect(next.dates).toHaveLength(1);
    expect(next.dates[0]).toMatchObject({ key: 'D3', date: '2027-05-08', modules: ['m1', 'm2', 'new-1'] });
  });

  it('two fills of one group date separate modules and the rest stay undated', () => {
    const modules = [...COURSE.modules, { id: 'm3', name: 'Graphs', concepts: [] }];
    const quiz = { id: 'D3', type: 'quiz', date: null, description: 'Quiz', modules: ['m1', 'm2', 'm3'] };
    const next = apply(toDraft({ ...COURSE, modules, dates: [quiz] }), suggest({
      dates: [fill(['m1'], '2027-02-01'), fill(['m3'], '2027-03-01')],
    }));
    expect(next.dates.map((d) => [d.date, d.modules]).sort()).toEqual([
      ['2027-02-01', ['m1']], ['2027-03-01', ['m3']], [null, ['m2']],
    ].sort());
  });

  it('a conflict keeps your date unless the file is chosen', () => {
    const suggestions = suggest({ dates: [{ kind: 'conflict', key: 'D1', date: '2027-02-17' }] });
    const dateOf = (change) => apply(toDraft(COURSE), suggestions, change).dates[0].date;
    expect(dateOf((c) => c)).toBe('2027-02-10');
    expect(dateOf((c) => withDate(c, 0, { use: true }))).toBe('2027-02-17');
  });

  it('unticking a suggested module drops its topics and its links to dates', () => {
    const suggestions = suggest({
      modules: EVERYTHING.modules,
      concepts: EVERYTHING.concepts,
      dates: [newDate(['m1', 'add-1'])],
    });
    const choices = { ...initialChoices(suggestions), modules: [false] };
    expect(isConceptUsed(suggestions, choices, 0)).toBe(true);
    expect(isConceptUsed(suggestions, choices, 1)).toBe(false);
    expect(dateModules(suggestions, choices, 0)).toEqual(['m1']);
    expect(chosenCount(suggestions, choices)).toBe(2);

    const next = applySuggestions(toDraft(COURSE), suggestions, choices);
    expect(next.modules.map((m) => m.name)).toEqual(['Recursion', 'Trees']);
    expect(next.dates.at(-1).modules).toEqual(['m1']);
  });

  it('existing topics keep their name, difficulty, place and finished mark', () => {
    const next = apply(toDraft(COURSE), EVERYTHING);
    expect(next.modules[0].concepts[0]).toEqual(toDraft(COURSE).modules[0].concepts[0]);
    expect(next.modules[0].concepts[1]).toMatchObject({
      name: 'Memoization', difficulty: 4, finished: false, source: 'week5.pdf',
    });
  });

  it('keys continue from the draft and never repeat', () => {
    const draft = addDate(addConcept(toDraft(COURSE), 'm1', 'Call stack')); // new-1 and new-2
    const next = apply(draft, EVERYTHING);
    const keys = [
      ...next.modules.flatMap((m) => [m.key, ...m.concepts.map((c) => c.key)]),
      ...next.dates.map((d) => d.key),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('a second file adds its name after the first', () => {
    const topic = { module: 'm1', name: 'Memoization', difficulty: 4, alsoIn: null };
    const first = apply(toDraft(COURSE), suggest({ concepts: [topic] }));
    expect(apply(first, suggest({ fileNames: ['b.pdf'], concepts: [topic] })).newFiles).toEqual(['week5.pdf', 'b.pdf']);
  });

  it('a draft with only a new file is dirty', () => {
    expect(isDirty(apply(toDraft(COURSE), NOTHING), COURSE)).toBe(true);
  });
});

describe('choosing modules for a date', () => {
  it('a date left without a module is a problem until one is chosen or it is unticked', () => {
    const draft = toDraft(COURSE);
    const suggestions = suggest({ modules: EVERYTHING.modules, dates: [newDate(['add-1']), fill([])] });
    const choices = { ...initialChoices(suggestions), modules: [false] };
    expect(choiceProblems(draft, suggestions, choices)).toEqual([
      'Choose a module for "Quiz 4", or untick it.',
      'Choose a module for "final", or untick it.',
    ]);
    const chosen = withDate(withDate(choices, 0, { modules: ['m2'] }), 1, { use: false });
    expect(choiceProblems(draft, suggestions, chosen)).toEqual([]);
  });

  it('offers a new date every kept module and the ticked new ones', () => {
    const draft = addModule(updateModule(toDraft(COURSE), 'm1', { removed: true }), 'Sets');
    const suggestions = suggest({ modules: EVERYTHING.modules, dates: [newDate([])] });
    const choices = initialChoices(suggestions);
    expect(moduleOptions(draft, suggestions, choices, 0)).toEqual([
      { key: 'm2', name: 'Trees', disabled: false },
      { key: 'new-1', name: 'Sets', disabled: false },
      { key: 'add-1', name: 'Graphs', disabled: false },
    ]);
    expect(moduleOptions(draft, suggestions, { ...choices, modules: [false] }, 0)).toHaveLength(2);
  });

  it('offers a fill only the modules its date covers, without those of another ticked fill', () => {
    const draft = updateDate(toDraft(COURSE), 'D1', { date: null });
    const suggestions = suggest({
      dates: [fill(['m1']), fill(['m2']), { kind: 'fill', key: 'D1', date: '2027-02-01', modules: ['m1'] }],
    });
    const choices = initialChoices(suggestions);
    const disabled = (c, i) => moduleOptions(draft, suggestions, c, i).filter((o) => o.disabled).map((o) => o.key);
    expect(moduleOptions(draft, suggestions, choices, 2).map((o) => o.key)).toEqual(['m1']);
    expect(disabled(choices, 0)).toEqual(['m2']);
    expect(disabled(choices, 1)).toEqual(['m1']);
    expect(disabled(choices, 2)).toEqual([]);
    expect(disabled(withDate(choices, 1, { use: false }), 0)).toEqual([]);
  });

  it('a module claimed by two fills goes to the first when that one is ticked again', () => {
    const suggestions = suggest({ dates: [fill(['m1'], '2027-02-01'), fill(['m1', 'm2'], '2027-03-01')] });
    const choices = initialChoices(suggestions);
    expect(dateModules(suggestions, choices, 1)).toEqual(['m2']);
    const next = applySuggestions(toDraft(COURSE), suggestions, choices);
    expect(next.dates.filter((d) => d.type === 'final').map((d) => [d.date, d.modules]).sort()).toEqual([
      ['2027-02-01', ['m1']], ['2027-03-01', ['m2']],
    ]);
  });
});

describe('isNamedDifferently', () => {
  const quiz1 = { type: 'quiz', description: 'Quiz 1' };
  it.each([
    ['the same, apart from capitals and spaces', { type: 'Quiz', description: ' quiz  1' }, quiz1, false],
    ['only the same type', { type: 'quiz', description: '' }, quiz1, false],
    ['nothing at all', { type: null, description: ' ' }, quiz1, false],
    ['another description', { type: 'quiz', description: 'Quiz 4' }, quiz1, true],
    ['another type', { type: 'midterm', description: 'Quiz 1' }, quiz1, true],
    ['a description yours lacks', { type: 'quiz', description: 'Quiz 4' }, { type: 'quiz', description: null }, true],
    ['a type yours lacks', { type: 'quiz', description: '' }, { type: null, description: 'Quiz 1' }, true],
  ])('is right when the file gives %s', (_, theirs, yours, different) => {
    expect(isNamedDifferently(theirs, yours)).toBe(different);
  });
});
