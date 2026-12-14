import { describe, it, expect } from 'vitest';
import {
  toDraft,
  renameCourse,
  addModule,
  updateModule,
  shiftModule,
  addConcept,
  updateConcept,
  shiftConcept,
  moveConcept,
  addDate,
  updateDate,
  setDateFor,
  coveredModules,
  needsModuleChoice,
  hasUpcomingDate,
  problems,
  removals,
  toRequest,
  toPreviewOutline,
  isDirty,
} from './outline';

const TODAY = '2026-12-13';
const NAME_PROBLEM = 'Every course, module and topic needs a name.';

const FINAL = { id: 'D1', type: 'final', date: '2027-05-08', description: '', modules: ['m1', 'm2'] };

function makeCourse(overrides = {}) {
  return {
    id: 'cs-1',
    courseId: 'cs-1',
    name: 'CS 1',
    version: 'v1',
    modules: [
      { id: 'm1', name: 'Arrays', concepts: [{ id: 'c1', name: 'Sorting', difficulty: 3 }] },
      { id: 'm2', name: 'Trees', concepts: [{ id: 'c2', name: 'Heaps', difficulty: 4 }] },
    ],
    dates: [FINAL],
    finishedIds: ['c1'],
    ...overrides,
  };
}

const draftOf = (overrides) => toDraft(makeCourse(overrides));
const request = (draft) => toRequest(draft, 'v1', TODAY);
const topics = (draft) => request(draft).modules.map((m) => m.concepts.map((c) => c.name));

// Three quizzes the syllabus listed without dates, read as one group.
const UNDATED = { id: 'D1', type: 'quiz', date: null, description: 'Quiz', modules: ['m1', 'm2', 'm3'] };
const THREE_MODULES = [
  ...makeCourse().modules,
  { id: 'm3', name: 'Graphs', concepts: [] },
];

describe('an untouched draft', () => {
  it('is not dirty and removes nothing', () => {
    const course = makeCourse();
    const draft = toDraft(course);
    expect(isDirty(draft, course)).toBe(false);
    expect(toRequest(draft, 'v1', TODAY)).toEqual({
      version: 'v1',
      today: TODAY,
      name: 'CS 1',
      modules: course.modules,
      dates: course.dates,
      removedConcepts: [],
      removedDates: [],
      newFiles: [],
    });
  });

  it('knows which topics are finished', () => {
    const [arrays, trees] = draftOf().modules;
    expect([arrays.concepts[0].finished, trees.concepts[0].finished]).toEqual([true, false]);
  });

  it.each([
    ['text that is not a date', { date: 'TBD' }],
    ['no type', { type: null }],
    ['an unusual type', { type: 'lab report' }],
    ['no description', { description: null }],
  ])('sends back %s unchanged', (_, fields) => {
    const dates = [{ ...FINAL, ...fields }];
    expect(request(draftOf({ dates })).dates).toEqual(dates);
  });
});

describe('changing the course, modules and topics', () => {
  it('renames the course without changing the draft it was given', () => {
    const course = makeCourse();
    const draft = toDraft(course);
    const renamed = renameCourse(draft, 'CS 2');
    expect(request(renamed).name).toBe('CS 2');
    expect(draft.name).toBe('CS 1');
    expect(isDirty(renamed, course)).toBe(true);
  });

  it('renames a module', () => {
    const draft = updateModule(draftOf(), 'm2', { name: 'Forests' });
    expect(request(draft).modules.map((m) => m.name)).toEqual(['Arrays', 'Forests']);
  });

  it('moves a module, and leaves the first and last in place at the ends', () => {
    const names = (draft) => request(draft).modules.map((m) => m.name);
    expect(names(shiftModule(draftOf(), 'm2', -1))).toEqual(['Trees', 'Arrays']);
    expect(names(shiftModule(draftOf(), 'm1', 1))).toEqual(['Trees', 'Arrays']);
    expect(names(shiftModule(draftOf(), 'm1', -1))).toEqual(['Arrays', 'Trees']);
    expect(names(shiftModule(draftOf(), 'm2', 1))).toEqual(['Arrays', 'Trees']);
  });

  it('adds a topic with a new key and middle difficulty', () => {
    const draft = addConcept(draftOf(), 'm1', 'Searching');
    expect(request(draft).modules[0].concepts[1]).toEqual({ key: 'new-1', name: 'Searching', difficulty: 3 });
  });

  it('gives every new item its own key', () => {
    const draft = addDate(addModule(addConcept(draftOf(), 'm1', 'Searching'), 'Graphs'));
    const body = request(draft);
    expect([body.modules[0].concepts[1].key, body.modules[2].key, body.dates[1].key])
      .toEqual(['new-1', 'new-2', 'new-3']);
  });

  it('changes the name and difficulty of a topic', () => {
    const draft = updateConcept(draftOf(), 'c2', { name: 'Binary heaps', difficulty: 5 });
    expect(request(draft).modules[1].concepts).toEqual([{ id: 'c2', name: 'Binary heaps', difficulty: 5 }]);
  });

  it('reorders topics inside their module', () => {
    const draft = addConcept(draftOf(), 'm1', 'Searching');
    expect(topics(shiftConcept(draft, 'new-1', -1))[0]).toEqual(['Searching', 'Sorting']);
    expect(topics(shiftConcept(draft, 'c1', 1))[0]).toEqual(['Searching', 'Sorting']);
    expect(topics(shiftConcept(draft, 'c1', -1))[0]).toEqual(['Sorting', 'Searching']);
  });

  it('moves a topic to the end of another module with its progress', () => {
    const draft = moveConcept(draftOf(), 'c1', 'm2');
    expect(topics(draft)).toEqual([[], ['Heaps', 'Sorting']]);
    expect(draft.modules[1].concepts[1].finished).toBe(true);
    expect(request(draft).removedConcepts).toEqual([]);
  });
});

describe('removing and undoing', () => {
  it('lists a removed topic and whether it was finished', () => {
    const draft = updateConcept(draftOf(), 'c1', { removed: true });
    expect(topics(draft)).toEqual([[], ['Heaps']]);
    expect(request(draft).removedConcepts).toEqual([{ id: 'c1', finished: true }]);
  });

  it('is clean again after Undo', () => {
    const course = makeCourse();
    const removed = updateConcept(toDraft(course), 'c1', { removed: true });
    expect(isDirty(removed, course)).toBe(true);
    expect(isDirty(updateConcept(removed, 'c1', { removed: false }), course)).toBe(false);
  });

  it('lists the topics of a removed module, finished or not', () => {
    const concepts = [...makeCourse().modules[0].concepts, { id: 'c3', name: 'Searching', difficulty: 2 }];
    const modules = [{ id: 'm1', name: 'Arrays', concepts }, makeCourse().modules[1]];
    const draft = updateModule(draftOf({ modules }), 'm1', { removed: true });
    expect(request(draft).modules.map((m) => m.id)).toEqual(['m2']);
    expect(request(draft).removedConcepts).toEqual([
      { id: 'c1', finished: true },
      { id: 'c3', finished: false },
    ]);
  });

  it('keeps a topic moved out of a module before the module is removed', () => {
    const draft = updateModule(moveConcept(draftOf(), 'c1', 'm2'), 'm1', { removed: true });
    expect(topics(draft)).toEqual([['Heaps', 'Sorting']]);
    expect(request(draft).removedConcepts).toEqual([]);
  });

  it('lists a removed date', () => {
    const draft = updateDate(draftOf(), 'D1', { removed: true });
    expect(request(draft)).toMatchObject({ dates: [], removedDates: ['D1'] });
  });

  it('leaves removed new items out of the request', () => {
    const course = makeCourse();
    let draft = addDate(addModule(addConcept(toDraft(course), 'm1', 'Searching'), 'Graphs'));
    draft = updateConcept(draft, 'new-1', { removed: true });
    draft = updateModule(draft, 'new-2', { removed: true });
    draft = updateDate(draft, 'new-3', { removed: true });
    expect(isDirty(draft, course)).toBe(false);
  });

  it('summarises what saving would remove', () => {
    const dates = [FINAL, { id: 'D2', type: 'quiz', date: '2027-03-03', description: 'Quiz 2', modules: ['m1'] }];
    let draft = draftOf({ dates });
    expect(removals(draft)).toEqual({ finished: [], unfinishedCount: 0, dates: [] });
    draft = updateModule(draft, 'm1', { removed: true });
    draft = updateConcept(draft, 'c2', { removed: true });
    draft = updateDate(draft, 'D1', { removed: true });
    draft = updateDate(draft, 'D2', { removed: true });
    expect(removals(draft)).toEqual({
      finished: ['Sorting'],
      unfinishedCount: 1,
      dates: ['final, May 8', 'Quiz 2, Mar 3'],
    });
  });
});

it('still names a finished topic whose name was cleared before it was removed', () => {
  const draft = updateConcept(draftOf(), 'c1', { name: ' ', removed: true });
  expect(removals(draft).finished).toEqual(['a topic without a name']);
});

describe('dates and the modules they cover', () => {
  it('a new module joins a final that covers every module, but not a quiz that covers one', () => {
    const quiz = { id: 'D2', type: 'quiz', date: null, description: 'Quiz 1', modules: ['m1'] };
    const draft = addModule(draftOf({ dates: [FINAL, quiz] }), 'Graphs');
    expect(request(draft).dates.map((d) => d.modules)).toEqual([['m1', 'm2', 'new-1'], ['m1']]);
  });

  it('a new module ignores removed modules and removed dates when it joins', () => {
    const quiz = { id: 'D2', type: 'quiz', date: null, description: 'Quiz 1', modules: ['m1'] };
    let draft = updateModule(draftOf({ dates: [FINAL, quiz] }), 'm2', { removed: true });
    draft = updateDate(draft, 'D1', { removed: true });
    draft = addModule(draft, 'Graphs');
    expect(draft.dates.map((d) => d.modules)).toEqual([['m1', 'm2'], ['m1', 'new-1']]);
  });

  it('the first module of a course joins no date', () => {
    const draft = addModule(addDate(draftOf({ modules: [], dates: [], finishedIds: [] })), 'Arrays');
    expect(draft.dates[0].modules).toEqual([]);
  });

  it('a new date starts as an exam without a date or modules', () => {
    expect(addDate(draftOf()).dates[1]).toEqual({
      key: 'new-1', type: 'exam', date: null, description: '', modules: [], removed: false, fromStored: false,
    });
  });

  it('changing a date once keeps every module it covers', () => {
    const draft = updateDate(draftOf(), 'D1', { date: '2027-05-09' });
    expect(request(draft).dates).toEqual([{ ...FINAL, date: '2027-05-09' }]);
  });

  it('ignores the order in which modules were ticked', () => {
    const course = makeCourse();
    expect(isDirty(updateDate(toDraft(course), 'D1', { modules: ['m2', 'm1'] }), course)).toBe(false);
  });

  it('removing the only module of a date is a problem until Undo', () => {
    const quiz = { id: 'D1', type: 'quiz', date: null, description: 'Quiz 2', modules: ['m1'] };
    const removed = updateModule(draftOf({ dates: [quiz] }), 'm1', { removed: true });
    expect(coveredModules(removed, removed.dates[0])).toEqual([]);
    expect(problems(removed)).toEqual(['Choose a module for "Quiz 2", or remove it.']);

    const restored = updateModule(removed, 'm1', { removed: false });
    expect(coveredModules(restored, restored.dates[0])).toEqual(['m1']);
    expect(problems(restored)).toEqual([]);
  });

  it('a removed date needs no module', () => {
    expect(problems(updateDate(addDate(draftOf()), 'new-1', { removed: true }))).toEqual([]);
  });

  it.each([
    [{ description: 'Quiz 2', type: 'quiz' }, 'Choose a module for "Quiz 2", or remove it.'],
    [{ description: ' ', type: 'quiz' }, 'Choose a module for "quiz", or remove it.'],
    [{ description: null, type: null }, 'Choose a module for this date, or remove it.'],
  ])('names a date without a module: %j', (fields, message) => {
    const dates = [{ ...FINAL, ...fields, modules: [] }];
    expect(problems(draftOf({ dates }))).toEqual([message]);
  });

  it('asks which modules a date is for only when an undated one covers several', () => {
    const asks = (fields) => {
      const draft = draftOf({ dates: [{ ...FINAL, ...fields }] });
      return needsModuleChoice(draft, draft.dates[0]);
    };
    expect(asks({ date: null })).toBe(true);
    expect(asks({ date: 'TBD' })).toBe(true);
    expect(asks({ date: null, modules: ['m1'] })).toBe(false);
    expect(asks({})).toBe(false);
  });

  it('dating one of three undated quizzes leaves two undated', () => {
    const draft = setDateFor(
      draftOf({ modules: THREE_MODULES, dates: [UNDATED] }), 'D1', '2027-02-03', ['m2'],
    );
    expect(request(draft).dates).toEqual([
      { ...UNDATED, modules: ['m1', 'm3'] },
      { key: 'new-1', type: 'quiz', date: '2027-02-03', description: 'Quiz', modules: ['m2'] },
    ]);
    expect(request(draft).removedDates).toEqual([]);
  });

  it('names a date split off from a stored one when it is removed, but sends no unknown id', () => {
    const split = setDateFor(
      draftOf({ modules: THREE_MODULES, dates: [UNDATED] }), 'D1', '2027-02-03', ['m2'],
    );
    const draft = updateDate(split, 'new-1', { removed: true });
    expect(removals(draft).dates).toEqual(['Quiz, Feb 3']);
    expect(request(draft)).toMatchObject({ dates: [{ ...UNDATED, modules: ['m1', 'm3'] }], removedDates: [] });
  });

  it('does not name a date that was added and removed here', () => {
    const draft = updateDate(addDate(draftOf()), 'new-1', { removed: true });
    expect(removals(draft).dates).toEqual([]);
  });

  it('dating all covered modules updates the date itself', () => {
    const draft = setDateFor(
      draftOf({ modules: THREE_MODULES, dates: [UNDATED] }), 'D1', '2027-02-03', ['m3', 'm1', 'm2'],
    );
    expect(request(draft).dates).toEqual([{ ...UNDATED, date: '2027-02-03' }]);
  });

  it('only a kept, real, future date is upcoming', () => {
    const upcoming = (fields) => hasUpcomingDate(draftOf({ dates: [{ ...FINAL, ...fields }] }), 'm1', TODAY);
    expect(upcoming({})).toBe(true);
    expect(upcoming({ modules: ['m2'] })).toBe(false);
    for (const date of [null, 'TBD', '2027-02-30', '2026-02-30', '2026-12-12', TODAY]) {
      expect(upcoming({ date })).toBe(false);
    }
    expect(hasUpcomingDate(updateDate(draftOf(), 'D1', { removed: true }), 'm1', TODAY)).toBe(false);
    expect(hasUpcomingDate(draftOf({ dates: [] }), 'm1', TODAY)).toBe(false);
  });
});

describe('blank names', () => {
  it.each([
    ['course', (draft) => renameCourse(draft, '  ')],
    ['module', (draft) => updateModule(draft, 'm1', { name: '' })],
    ['topic', (draft) => updateConcept(draft, 'c1', { name: ' ' })],
    ['new topic', (draft) => addConcept(draft, 'm1', '')],
  ])('are a problem for a %s', (_, change) => {
    expect(problems(change(draftOf()))).toEqual([NAME_PROBLEM]);
  });

  it('do not matter on something that is removed', () => {
    let draft = updateConcept(draftOf(), 'c1', { name: '', removed: true });
    draft = updateModule(addConcept(draft, 'm2', ''), 'm2', { name: '', removed: true });
    expect(problems(draft)).toEqual([]);
  });
});

describe('what is sent with a new file', () => {
  it('names the kept items by key and leaves out removed ones', () => {
    const quiz = { id: 'D2', type: null, date: 'TBD', description: null, modules: ['m1'] };
    let draft = addConcept(draftOf({ dates: [FINAL, quiz] }), 'm2', '');
    draft = updateConcept(draft, 'c2', { removed: true });
    draft = updateModule(addModule(draft, ''), 'm1', { removed: true });
    draft = updateDate(draft, 'D1', { removed: true });
    expect(toPreviewOutline(draft)).toEqual({
      modules: [
        { key: 'm2', name: 'Trees', concepts: [{ key: 'new-1', name: '' }] },
        { key: 'new-2', name: '', concepts: [] },
      ],
      dates: [{ key: 'D2', type: null, date: 'TBD', description: null, modules: [] }],
    });
  });
});
