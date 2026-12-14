const { outlineVersion, groupDates, checkOutline, needsReplan } = require('../services/outline');

const FINAL = { type: 'final', date: '2027-05-08', description: '' };
const UNDATED_QUIZ = { type: 'quiz', date: null, description: '' };
const NAME_MESSAGE = 'Every course, module and topic needs a name.';

// CS 1 with a final covering both modules; m1 and m2 can get extra date rows.
function makeCourse({ m1 = [], m2 = [] } = {}) {
  return {
    id: 'cs-1',
    name: 'CS 1',
    mode: null,
    modules: [
      {
        id: 'm1',
        name: 'Arrays',
        concepts: [
          { id: 'c1', name: 'Sorting', difficulty: 3 },
          { id: 'c3', name: 'Searching', difficulty: 2 },
        ],
        assessmentDates: [{ ...FINAL }, ...m1.map((row) => ({ ...row }))],
      },
      {
        id: 'm2',
        name: 'Trees',
        concepts: [{ id: 'c2', name: 'Heaps', difficulty: 4 }],
        assessmentDates: [{ ...FINAL }, ...m2.map((row) => ({ ...row }))],
      },
    ],
  };
}

// What the editor sends when nothing was changed.
function makeBody(course) {
  return structuredClone({
    name: course.name,
    modules: course.modules.map(({ id, name, concepts }) => ({ id, name, concepts })),
    dates: groupDates(course),
    removedConcepts: [],
    removedDates: [],
  });
}

const check = (course, body, finished = []) => checkOutline(course, new Set(finished), body);

// The RequestError thrown for a body, so its status and message can be checked.
function refusal(course, body, finished) {
  try {
    check(course, body, finished);
  } catch (err) {
    return { name: err.name, status: err.status, message: err.message };
  }
  throw new Error('The body was accepted.');
}

describe('outlineVersion', () => {
  const version = outlineVersion(makeCourse());

  test('is a SHA-256 hex string that stays the same for the same outline', () => {
    expect(version).toMatch(/^[0-9a-f]{64}$/);
    expect(outlineVersion(makeCourse())).toBe(version);
  });

  test.each([
    ['course name', (c) => { c.name = 'CS 2'; }],
    ['module name', (c) => { c.modules[0].name = 'Lists'; }],
    ['module id', (c) => { c.modules[0].id = 'other'; }],
    ['module order', (c) => { c.modules.reverse(); }],
    ['topic name', (c) => { c.modules[0].concepts[0].name = 'Merge sort'; }],
    ['topic id', (c) => { c.modules[0].concepts[0].id = 'other'; }],
    ['topic order', (c) => { c.modules[0].concepts.reverse(); }],
    ['difficulty', (c) => { c.modules[0].concepts[0].difficulty = 5; }],
    ['date', (c) => { c.modules[0].assessmentDates[0].date = '2027-05-09'; }],
    ['date type', (c) => { c.modules[0].assessmentDates[0].type = null; }],
    ['date description', (c) => { c.modules[0].assessmentDates[0].description = 'Room 2'; }],
  ])('changes with the %s', (_what, change) => {
    const course = makeCourse();
    change(course);
    expect(outlineVersion(course)).not.toBe(version);
  });

  test('ignores details that are not part of the outline', () => {
    expect(outlineVersion({ ...makeCourse(), mode: 'ahead', confirmedAt: 'now' })).toBe(version);
  });
});

describe('groupDates', () => {
  test('groups a final shared by two modules into D1 with both ids', () => {
    expect(groupDates(makeCourse())).toEqual([{ id: 'D1', ...FINAL, modules: ['m1', 'm2'] }]);
  });

  test('numbers dates by first appearance and keeps different ones apart', () => {
    const course = makeCourse({ m1: [UNDATED_QUIZ], m2: [{ ...UNDATED_QUIZ, date: 'TBD' }] });
    expect(groupDates(course).map((d) => [d.id, d.date, d.modules])).toEqual([
      ['D1', '2027-05-08', ['m1', 'm2']],
      ['D2', null, ['m1']],
      ['D3', 'TBD', ['m2']],
    ]);
  });

  test('pairs repeats by occurrence', () => {
    const course = makeCourse({ m1: [UNDATED_QUIZ, UNDATED_QUIZ], m2: [UNDATED_QUIZ] });
    expect(groupDates(course).slice(1).map((d) => d.modules)).toEqual([['m1', 'm2'], ['m1']]);
  });
});

describe('checkOutline', () => {
  test('returns an unchanged outline ready to store', () => {
    const course = makeCourse({ m1: [UNDATED_QUIZ, UNDATED_QUIZ] });
    const { id, mode, ...outline } = course;
    expect(check(course, makeBody(course))).toEqual({ ...outline, newFiles: [] });
  });

  test('trims names and leaves ids off new items', () => {
    const course = makeCourse();
    const body = makeBody(course);
    body.name = '  CS 1B ';
    body.modules[0].concepts.push({ key: 'new-1', name: ' Hashing ', difficulty: 2 });
    body.modules.push({ key: 'new-2', name: ' Graphs ', concepts: [] });
    body.dates[0].modules.push('new-2');

    const saved = check(course, body);

    expect(saved.name).toBe('CS 1B');
    expect(saved.modules[0].concepts[2]).toEqual({ name: 'Hashing', difficulty: 2 });
    expect(saved.modules[2]).toEqual({ name: 'Graphs', concepts: [], assessmentDates: [FINAL] });
  });

  test('copies one changed date to every module it names', () => {
    const course = makeCourse();
    const body = makeBody(course);
    body.dates[0].date = '2027-05-10';
    const dates = check(course, body).modules.map((m) => m.assessmentDates);
    expect(dates).toEqual([[{ ...FINAL, date: '2027-05-10' }], [{ ...FINAL, date: '2027-05-10' }]]);
  });

  test('dropping a module from a kept date needs no removedDates entry', () => {
    const course = makeCourse();
    const body = makeBody(course);
    body.dates[0].modules = ['m1'];
    expect(check(course, body).modules.map((m) => m.assessmentDates.length)).toEqual([1, 0]);
  });

  test('a date split off with a key leaves D1 on the other modules', () => {
    const course = makeCourse({ m1: [UNDATED_QUIZ], m2: [UNDATED_QUIZ] });
    const body = makeBody(course);
    body.dates[1].modules = ['m2'];
    body.dates.push({ key: 'new-1', ...UNDATED_QUIZ, date: '2027-02-01', modules: ['m1'] });
    const [m1, m2] = check(course, body).modules;
    expect(m1.assessmentDates).toEqual([FINAL, { ...UNDATED_QUIZ, date: '2027-02-01' }]);
    expect(m2.assessmentDates).toEqual([FINAL, UNDATED_QUIZ]);
  });

  test('keeps "TBD" on a stored date, refuses it on a new one', () => {
    const course = makeCourse({ m1: [{ ...UNDATED_QUIZ, date: 'TBD' }] });
    const body = makeBody(course);
    expect(check(course, body).modules[0].assessmentDates[1].date).toBe('TBD');

    body.dates.push({ key: 'new-1', ...UNDATED_QUIZ, date: 'TBD', modules: ['m1'] });
    expect(refusal(course, body)).toEqual({
      name: 'RequestError', status: 400, message: '"TBD" isn\'t a real date.',
    });
  });

  test('keeps a null type and the type "lab report"', () => {
    const course = makeCourse({
      m1: [{ type: null, date: null, description: null }, { ...UNDATED_QUIZ, type: 'lab report' }],
    });
    const rows = check(course, makeBody(course)).modules[0].assessmentDates;
    expect(rows.map((row) => row.type)).toEqual(['final', null, 'lab report']);
  });

  test('accepts removing everything when each topic and date is listed', () => {
    const course = makeCourse();
    const body = {
      name: 'CS 1',
      modules: [],
      dates: [],
      removedConcepts: [
        { id: 'c1', finished: true },
        { id: 'c2', finished: false },
        { id: 'c3', finished: false },
      ],
      removedDates: ['D1'],
    };
    expect(check(course, body, ['c1']).modules).toEqual([]);
  });

  test('keeps a topic that moved out of a removed module', () => {
    const course = makeCourse();
    const body = makeBody(course);
    body.modules[0].concepts.push(...body.modules.pop().concepts);
    body.dates[0].modules = ['m1'];
    expect(check(course, body).modules[0].concepts.map((c) => c.id)).toEqual(['c1', 'c3', 'c2']);
  });

  test('refuses with 409 when a topic was finished after the page was opened', () => {
    const course = makeCourse();
    const body = makeBody(course);
    body.modules[0].concepts.shift();
    body.removedConcepts = [{ id: 'c1', finished: false }];
    expect(refusal(course, body, ['c1'])).toEqual({
      name: 'RequestError',
      status: 409,
      message:
        '"Sorting" was finished after you opened this page. ' +
        'Load the latest version and make your changes again.',
    });
  });

  const DATE = { ...FINAL, modules: ['m1'] };

  test.each([
    ['no modules and nothing listed', (b) => { b.modules = []; b.dates = []; b.removedDates = ['D1']; },
      '"Sorting" is missing from this save. Nothing was changed.'],
    ['a topic without its id', (b) => { delete b.modules[1].concepts[0].id; b.modules[1].concepts[0].key = 'new-1'; },
      '"Heaps" is missing from this save. Nothing was changed.'],
    ['an unknown topic id', (b) => { b.modules[0].concepts[0].id = 'nope'; }],
    ['an unknown module id', (b) => { b.modules[0].id = 'nope'; }],
    ['an unknown date id', (b) => { b.dates[0].id = 'D9'; }],
    ['a repeated topic id', (b) => { b.modules[1].concepts.push({ ...b.modules[0].concepts[0] }); }],
    ['a repeated module id', (b) => { b.modules.push({ id: 'm1', name: 'Again', concepts: [] }); }],
    ['a repeated date id', (b) => { b.dates.push({ ...b.dates[0] }); }],
    ['a repeated key', (b) => {
      b.modules[0].concepts.push({ key: 'new-1', name: 'X', difficulty: 1 });
      b.modules.push({ key: 'new-1', name: 'Y', concepts: [] });
    }],
    ['a key that is also a stored id', (b) => { b.modules.push({ key: 'm1', name: 'Y', concepts: [] }); }],
    ['both an id and a key', (b) => { b.modules[0].key = 'new-1'; }],
    ['neither an id nor a key', (b) => { b.modules.push({ name: 'X', concepts: [] }); }],
    ['a module that is not an object', (b) => { b.modules.push(null); }],
    ['a topic that is not an object', (b) => { b.modules[0].concepts.push('X'); }],
    ['a date that is not an object', (b) => { b.dates.push(null); }],
    ['concepts that are not a list', (b) => { b.modules[0].concepts = {}; }],
    ['a blank course name', (b) => { b.name = ' '; }, NAME_MESSAGE],
    ['a blank module name', (b) => { b.modules[0].name = ''; }, NAME_MESSAGE],
    ['a blank topic name', (b) => { b.modules[0].concepts[0].name = '  '; }, NAME_MESSAGE],
    ['a name that is not text', (b) => { b.modules[0].name = 7; }, NAME_MESSAGE],
    ['difficulty 0', (b) => { b.modules[0].concepts[0].difficulty = 0; }],
    ['difficulty 6', (b) => { b.modules[0].concepts[0].difficulty = 6; }],
    ['difficulty 2.5', (b) => { b.modules[0].concepts[0].difficulty = 2.5; }],
    ['difficulty as text', (b) => { b.modules[0].concepts[0].difficulty = '3'; }],
    ['a numeric type', (b) => { b.dates[0].type = 7; }],
    ['a numeric description', (b) => { b.dates[0].description = 7; }],
    ['a date with no module', (b) => { b.dates[0].modules = []; }, 'Every date needs at least one module.'],
    ['a date without a modules list', (b) => { delete b.dates[0].modules; }, 'Every date needs at least one module.'],
    ['a date with an unknown module', (b) => { b.dates[0].modules = ['nope']; }],
    ['a date naming a module twice', (b) => { b.dates[0].modules = ['m1', 'm1']; }],
    ['a date that does not exist', (b) => { b.dates[0].date = '2026-02-30'; }, '"2026-02-30" isn\'t a real date.'],
    ['a stored date that is not listed', (b) => { b.dates = [{ key: 'new-1', ...DATE }]; }],
    ['a topic both kept and removed', (b) => { b.removedConcepts = [{ id: 'c1', finished: false }]; }],
    ['a date both kept and removed', (b) => { b.removedDates = ['D1']; }],
    ['an unknown removed topic', (b) => { b.removedConcepts = [{ id: 'nope', finished: false }]; }],
    ['a removed topic without finished', (b) => {
      b.modules[1].concepts = [];
      b.removedConcepts = [{ id: 'c2' }];
    }],
    ['an unknown removed date', (b) => { b.removedDates = ['D9']; }],
    ['missing modules', (b) => { delete b.modules; }],
    ['missing dates', (b) => { delete b.dates; }],
    ['missing removedConcepts', (b) => { delete b.removedConcepts; }],
    ['missing removedDates', (b) => { delete b.removedDates; }],
  ])('refuses %s', (_what, change, ...[message]) => {
    const course = makeCourse();
    const body = makeBody(course);
    change(body);
    const error = refusal(course, body);
    expect(error).toMatchObject({ name: 'RequestError', status: 400, message: expect.any(String) });
    if (message) expect(error.message).toBe(message);
  });
});

describe('new files', () => {
  const withFiles = (newFiles) => ({ ...makeBody(makeCourse()), newFiles });

  test('are trimmed, and empty when the save has none', () => {
    expect(check(makeCourse(), withFiles([' a.pdf ', 'a.pdf'])).newFiles).toEqual(['a.pdf', 'a.pdf']);
    expect(check(makeCourse(), withFiles(undefined)).newFiles).toEqual([]);
  });

  test.each([['a.pdf'], [null], [[7]], [[' ']], [[null]]])('are refused as %j', (newFiles) => {
    expect(refusal(makeCourse(), withFiles(newFiles))).toMatchObject({
      status: 400,
      message: "This course couldn't be read. Nothing was changed.",
    });
  });
});

describe('needsReplan', () => {
  function changed(change, options) {
    const before = makeCourse(options);
    const after = makeCourse(options);
    change(after);
    return needsReplan(before, after);
  }

  test.each([
    ['nothing', () => {}],
    ['names', (c) => {
      c.name = 'X';
      c.modules[0].name = 'X';
      c.modules[0].concepts[0].name = 'X';
    }],
    ['"TBD" to null', (c) => { c.modules[0].assessmentDates[1].date = null; }],
    ['the order of date rows', (c) => { c.modules[0].assessmentDates.reverse(); }],
  ])('is false after changing %s', (_what, change) => {
    expect(changed(change, { m1: [{ ...UNDATED_QUIZ, date: 'TBD' }] })).toBe(false);
  });

  test.each([
    ['difficulty', (c) => { c.modules[0].concepts[0].difficulty = 5; }],
    ['topic order', (c) => { c.modules[0].concepts.reverse(); }],
    ['module order', (c) => { c.modules.reverse(); }],
    ['a real date', (c) => { c.modules[0].assessmentDates[0].date = '2027-05-01'; }],
    ['a new topic', (c) => { c.modules[0].concepts.push({ id: 'c9', name: 'N', difficulty: 1 }); }],
    ['a removed module', (c) => { c.modules.pop(); }],
    ['the last topic of m1 moved to the start of m2', (c) => {
      c.modules[1].concepts.unshift(c.modules[0].concepts.pop());
    }],
  ])('is true after changing %s', (_what, change) => {
    expect(changed(change)).toBe(true);
  });
});
