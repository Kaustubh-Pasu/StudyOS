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

// The error after changing one thing in a good file.
function errorAfter(change) {
  const file = sampleFile();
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
