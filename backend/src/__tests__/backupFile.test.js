const { FORMAT_VERSION, buildBackup, parseBackup, summarizeBackup } = require('../services/backupFile');
const { RequestError } = require('../lib/errors');

const EXPORTED_AT = '2026-12-12T22:40:00.000Z';

function sampleData() {
  return {
    preferences: { availableDays: ['Monday', 'Friday'], dailyHours: 2.5 },
    courses: [
      {
        id: 'cs-101-abc',
        name: 'CS 101',
        mode: 'ahead',
        createdAt: '2026-12-01T00:00:00.000Z',
        confirmedAt: null,
        files: [{ name: 'Übung 1.pdf', addedAt: '2026-12-01T00:00:00.000Z' }],
        modules: [
          {
            name: 'Recursion',
            assessments: [
              { type: 'exam', date: '2027-02-10', description: 'Midterm' },
              { type: null, date: 'TBD', description: null },
            ],
            concepts: [
              {
                name: 'Base cases',
                difficulty: 2,
                finished: { plannedOn: '2026-12-10', position: 0, finishedOn: '2026-12-11' },
              },
              { name: 'Call stack', difficulty: 3, planned: { date: '2026-12-14', position: 1 } },
              { name: 'Memoization', difficulty: 4 },
            ],
          },
        ],
      },
    ],
  };
}

// The same data, with everything a student can add to it.
function fullData() {
  const data = sampleData();
  const [course] = data.courses;
  Object.assign(course.modules[0].concepts[0], {
    notes: 'Stop at 0.',
    guide: {
      summary: 'When to stop.',
      keyIdeas: ['Smallest input'],
      example: 'n === 0',
      mistakes: [],
      questions: [{ question: 'Why?', answer: 'To stop.' }],
    },
    cards: [
      {
        kind: 'topic',
        front: 'Explain "Base cases" from memory.',
        back: '',
        createdOn: '2026-12-11',
        dueOn: '2026-12-15',
        intervalDays: 3,
        ease: 2.3,
        reps: 2,
        lapses: 1,
        reviews: [{ reviewedOn: '2026-12-12', rating: 'again' }],
      },
    ],
  });
  course.grades = { target: 90, items: [{ name: 'Quiz', weight: 10, score: 11, maxScore: 10 }] };
  course.sessions = [
    { startedAt: '2026-12-11T15:00:00.000Z', studiedOn: '2026-12-11', seconds: 1500, topic: [0, 0] },
    { startedAt: '2026-12-12T15:00:00.000Z', studiedOn: '2026-12-12', seconds: 600, topic: null },
  ];
  data.todos = [
    {
      id: 'todo-1', title: 'Lab report', dueOn: '2026-12-15', dueTime: '17:00', courseId: 'cs-101-abc',
      doneOn: null, createdAt: '2026-12-10T00:00:00.000Z',
    },
  ];
  data.sessions = [{ startedAt: '2026-12-13T15:00:00.000Z', studiedOn: '2026-12-13', seconds: 60 }];
  return data;
}

function sampleFile() {
  return JSON.parse(JSON.stringify(buildBackup(sampleData(), EXPORTED_AT)));
}

function errorFrom(file) {
  try {
    parseBackup(file);
  } catch (err) {
    return err;
  }
  return null;
}

const fullFile = () => JSON.parse(JSON.stringify(buildBackup(fullData(), EXPORTED_AT)));

// The error after changing one thing in a good file.
function errorAfter(change, file = sampleFile()) {
  change(file);
  const err = errorFrom(file);
  expect(err).toBeInstanceOf(RequestError);
  expect(err.status).toBe(400);
  return err.message;
}

const firstConcepts = (file) => file.courses[0].modules[0].concepts;

describe('buildBackup and parseBackup', () => {
  it('labels the file with the app and format version', () => {
    expect(sampleFile()).toMatchObject({
      app: 'studyos',
      formatVersion: FORMAT_VERSION,
      exportedAt: EXPORTED_AT,
    });
  });

  it('reads back exactly what was written, including free-text dates', () => {
    expect(parseBackup(sampleFile())).toEqual({ exportedAt: EXPORTED_AT, ...sampleData() });
  });

  it('accepts a file with no preferences and no courses', () => {
    const file = JSON.parse(JSON.stringify(buildBackup({ preferences: null, courses: [] }, EXPORTED_AT)));
    expect(parseBackup(file)).toEqual({ exportedAt: EXPORTED_AT, preferences: null, courses: [] });
  });

  it.each([[undefined], [null]])('reads a course whose files are %j, as in older exports', (files) => {
    const file = sampleFile();
    file.courses[0].files = files;
    expect(file.formatVersion).toBe(1);
    expect(parseBackup(file).courses[0].files).toEqual([]);
  });

  it('drops fields it does not know', () => {
    const file = sampleFile();
    file.settings = { apiKey: 'x' };
    file.courses[0].color = 'red';
    firstConcepts(file)[2].note = 'hi';
    expect(parseBackup(file)).toEqual({ exportedAt: EXPORTED_AT, ...sampleData() });
  });
});

describe('what a student adds to their courses', () => {
  it('is read back exactly as it was written', () => {
    expect(fullFile().formatVersion).toBe(1);
    expect(parseBackup(fullFile())).toStrictEqual({ exportedAt: EXPORTED_AT, ...fullData() });
  });

  it('is left out of the file when there is nothing', () => {
    const data = sampleData();
    Object.assign(data.courses[0].modules[0].concepts[0], { notes: undefined, guide: undefined, cards: [] });
    Object.assign(data.courses[0], { grades: { target: null, items: [] }, sessions: [] });
    expect(buildBackup({ ...data, todos: [], sessions: [] }, EXPORTED_AT)).toStrictEqual(
      buildBackup(sampleData(), EXPORTED_AT)
    );
  });

  it('keeps a target without any grades', () => {
    const file = fullFile();
    file.courses[0].grades = { target: 85 };
    expect(parseBackup(file).courses[0].grades).toEqual({ target: 85, items: [] });
  });

  it('accepts a target of 0 or 100 and a grade name of 200 characters', () => {
    const file = fullFile();
    file.courses[0].grades = {
      target: 0,
      items: [{ name: 'x'.repeat(200), weight: 100, score: null, maxScore: 100 }],
    };
    expect(parseBackup(file).courses[0].grades.target).toBe(0);
    file.courses[0].grades.target = 100;
    expect(parseBackup(file).courses[0].grades).toEqual(file.courses[0].grades);
  });

  it('counts an emoji as one character', () => {
    const file = fullFile();
    file.todos[0].title = '\u{1F4DA}'.repeat(300);
    expect(parseBackup(file).todos[0].title).toBe(file.todos[0].title);
  });

  const topic = (file) => firstConcepts(file)[0];
  const card = (file) => topic(file).cards[0];

  it.each([
    ['numeric notes', (f) => { topic(f).notes = 7; }],
    ['notes that are too long', (f) => { topic(f).notes = 'x'.repeat(50001); }],
    ['a guide that is text', (f) => { topic(f).guide = 'read this'; }],
    ['a guide without key ideas', (f) => { delete topic(f).guide.keyIdeas; }],
    ['a guide question without its answer', (f) => { delete topic(f).guide.questions[0].answer; }],
    ['cards that are not a list', (f) => { topic(f).cards = {}; }],
    ['a card that is null', (f) => { topic(f).cards = [null]; }],
    ['an unknown kind of card', (f) => { card(f).kind = 'photo'; }],
    ['a question without an answer', (f) => { card(f).kind = 'card'; }],
    ['a card that is too long', (f) => { Object.assign(card(f), { kind: 'card', back: 'x'.repeat(2001) }); }],
    ['two cards for the whole topic', (f) => { topic(f).cards.push(card(f)); }],
    ['an impossible due date', (f) => { card(f).dueOn = '2026-02-30'; }],
    ['an interval of half a day', (f) => { card(f).intervalDays = 0.5; }],
    ['an interval over a year', (f) => { card(f).intervalDays = 366; }],
    ['an ease below the lowest', (f) => { card(f).ease = 1; }],
    ['negative lapses', (f) => { card(f).lapses = -1; }],
    ['an unknown rating', (f) => { card(f).reviews[0].rating = 'perfect'; }],
    ['a review without a date', (f) => { delete card(f).reviews[0].reviewedOn; }],
    ['grades that are a list', (f) => { f.courses[0].grades = []; }],
    ['a text target', (f) => { f.courses[0].grades.target = '90'; }],
    ['a target over 100', (f) => { f.courses[0].grades.target = 101; }],
    ['a grade without a name', (f) => { delete f.courses[0].grades.items[0].name; }],
    ['a grade name over 200 characters', (f) => { f.courses[0].grades.items[0].name = 'x'.repeat(201); }],
    ['a weight over 100', (f) => { f.courses[0].grades.items[0].weight = 101; }],
    ['a negative score', (f) => { f.courses[0].grades.items[0].score = -1; }],
    ['a highest score of 0', (f) => { f.courses[0].grades.items[0].maxScore = 0; }],
    ['sessions that are not a list', (f) => { f.courses[0].sessions = 'none'; }],
    ['a session of 0 seconds', (f) => { f.courses[0].sessions[0].seconds = 0; }],
    ['a session over 12 hours', (f) => { f.courses[0].sessions[0].seconds = 43201; }],
    ['a session without its start', (f) => { delete f.courses[0].sessions[0].startedAt; }],
    ['a session for a topic that is not there', (f) => { f.courses[0].sessions[0].topic = [0, 3]; }],
    ['a session for a module that is not there', (f) => { f.courses[0].sessions[0].topic = [1, 0]; }],
    ['a session for half a place', (f) => { f.courses[0].sessions[0].topic = [0]; }],
  ])('refuses %s and names the course', (_label, change) => {
    expect(errorAfter(change, fullFile())).toContain('CS 101');
  });

  it.each([
    ['a course that is not in the file', (f) => { f.todos[0].courseId = 'art'; }],
    ['an unsafe id', (f) => { f.todos[0].id = '../x'; }],
    ['a repeated id', (f) => { f.todos.push(f.todos[0]); }],
    ['an impossible day', (f) => { f.todos[0].dueOn = '2026-02-30'; }],
    ['an impossible time', (f) => { f.todos[0].dueTime = '24:00'; }],
    ['a time without a day', (f) => { f.todos[0].dueOn = null; }],
    ['no date it was added', (f) => { delete f.todos[0].createdAt; }],
  ])('refuses a to-do with %s and names it', (_label, change) => {
    expect(errorAfter(change, fullFile())).toContain('"Lab report"');
  });

  it('refuses to-dos and study time it cannot read', () => {
    expect(errorAfter((f) => { f.todos = {}; })).toContain("to-dos are not a list");
    expect(errorAfter((f) => { f.todos = [{ title: '' }]; })).toContain('To-do 1');
    expect(errorAfter((f) => { f.sessions = [{}]; })).toContain('study time');
  });
});

describe('dates an old import stored although they do not exist', () => {
  it('moves them to the last real day of the month, so the file imports with finished work kept', () => {
    const data = sampleData();
    const [done, planned] = data.courses[0].modules[0].concepts;
    done.finished = { plannedOn: '2026-02-30', position: 0, finishedOn: '2026-13-45' };
    planned.planned = { date: '2026-00-00', position: 1 };

    const concepts = firstConcepts(parseBackup(buildBackup(data, EXPORTED_AT)));

    expect(concepts[0].finished).toEqual({ plannedOn: '2026-02-28', position: 0, finishedOn: '2026-12-31' });
    expect(concepts[1].planned).toEqual({ date: '2026-01-01', position: 1 });
  });
});

describe('parseBackup refusals', () => {
  it('calls them topics, like the screens do', () => {
    expect(errorAfter((f) => { delete f.courses[0].modules[0].concepts; })).toContain('has no list of topics');
    expect(errorAfter((f) => { delete firstConcepts(f)[0].name; })).toContain('a topic has no name');
  });

  it.each([[undefined], [null], [[]], [{}], ['text'], [{ app: 'other', formatVersion: 1 }]])(
    'says %j is not a StudyOS export',
    (file) => {
      expect(errorFrom(file).message).toBe("This isn't a StudyOS export.");
    }
  );

  it('asks for an update when the format is newer', () => {
    expect(errorAfter((f) => { f.formatVersion = FORMAT_VERSION + 1; })).toContain('newer version of StudyOS');
  });

  it.each([[0], ['1'], [1.5], [undefined]])('refuses format version %j', (version) => {
    expect(errorAfter((f) => { f.formatVersion = version; })).toBe("This isn't a StudyOS export.");
  });

  it('refuses a missing course list', () => {
    expect(errorAfter((f) => { delete f.courses; })).toContain('courses');
  });

  it.each([['../x'], ['a..b'], [''], [7]])('refuses the course id %j', (id) => {
    expect(errorAfter((f) => { f.courses[0].id = id; })).toContain('CS 101');
  });

  it('refuses a repeated course id', () => {
    const message = errorAfter((f) => { f.courses.push({ ...f.courses[0], name: 'Copy' }); });
    expect(message).toContain('Copy');
  });

  it.each([
    ['modules missing', (f) => { delete f.courses[0].modules; }],
    ['a module that is null', (f) => { f.courses[0].modules[0] = null; }],
    ['a module with no name', (f) => { delete f.courses[0].modules[0].name; }],
    ['concepts missing', (f) => { delete f.courses[0].modules[0].concepts; }],
    ['a numeric assessment date', (f) => { f.courses[0].modules[0].assessments[0].date = 20270210; }],
    ['a numeric mode', (f) => { f.courses[0].mode = 1; }],
    ['difficulty 6', (f) => { firstConcepts(f)[0].difficulty = 6; }],
    ['difficulty 2.5', (f) => { firstConcepts(f)[0].difficulty = 2.5; }],
    ['an impossible planned date', (f) => { firstConcepts(f)[1].planned.date = '2026-02-30'; }],
    ['an impossible finish date', (f) => { firstConcepts(f)[0].finished.finishedOn = 'soon'; }],
    ['a negative position', (f) => { firstConcepts(f)[1].planned.position = -1; }],
    ['files that are text', (f) => { f.courses[0].files = 'syllabus.pdf'; }],
    ['a file that is null', (f) => { f.courses[0].files = [null]; }],
    ['a file with a numeric name', (f) => { f.courses[0].files[0].name = 7; }],
    ['a file without its date', (f) => { delete f.courses[0].files[0].addedAt; }],
    ['a concept both planned and finished', (f) => {
      firstConcepts(f)[0].planned = { date: '2026-12-14', position: 0 };
    }],
  ])('refuses %s and names the course', (_label, change) => {
    expect(errorAfter(change)).toContain('CS 101');
  });

  it.each([
    ['0 hours', { availableDays: ['Monday'], dailyHours: 0 }],
    ['text hours', { availableDays: ['Monday'], dailyHours: '2' }],
    ['no days', { availableDays: [], dailyHours: 2 }],
    ['numeric days', { availableDays: [1], dailyHours: 2 }],
    ['a list', []],
  ])('refuses preferences with %s', (_label, preferences) => {
    expect(errorAfter((f) => { f.preferences = preferences; })).toContain('study days');
  });
});

describe('summarizeBackup', () => {
  it('counts the work and compares each course with the stored ones', () => {
    const file = sampleFile();
    file.courses.push({ ...file.courses[0], id: 'bio', name: ' biology ', modules: [] });
    file.courses.push({ ...file.courses[0], id: 'art', name: 'Art', modules: [] });
    const existing = [{ id: 'cs-101-abc', name: 'Renamed' }, { id: 'other', name: 'Biology' }];

    expect(summarizeBackup(parseBackup(file), existing)).toEqual({
      exportedAt: EXPORTED_AT,
      hasPreferences: true,
      courses: [
        { id: 'cs-101-abc', name: 'CS 101', conceptCount: 3, finishedCount: 1, status: 'already_here' },
        { id: 'bio', name: ' biology ', conceptCount: 0, finishedCount: 0, status: 'same_name' },
        { id: 'art', name: 'Art', conceptCount: 0, finishedCount: 0, status: 'new' },
      ],
    });
  });
});
