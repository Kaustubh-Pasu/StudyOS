jest.mock('../services/providers');

const { generateText } = require('../services/providers');
const { ProviderError } = require('../services/providers/errors');
const {
  parseSyllabus,
  parseModuleSupplement,
  chatSetup,
  chatReschedule,
} = require('../services/ai');

beforeEach(() => {
  generateText.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('parseModuleSupplement', () => {
  it('returns parsed concepts for the given module names', async () => {
    const moduleNames = ['Module A'];
    const expected = {
      modules: [
        {
          name: 'Module A',
          concepts: [{ name: 'Concept 1', difficulty: 3 }],
          assessmentDates: [],
        },
      ],
    };

    generateText.mockResolvedValueOnce(JSON.stringify(expected));

    const result = await parseModuleSupplement(moduleNames, 'textbook content');

    expect(result.modules).toHaveLength(1);
    expect(result.modules[0].name).toBe('Module A');
    expect(result.modules[0].concepts[0].name).toBe('Concept 1');
    expect(result.modules[0].assessmentDates).toEqual([]);
  });

  it('includes module names in the prompt', async () => {
    const moduleNames = ['Intro to Graphs', 'Hashing'];
    const response = {
      modules: [
        { name: 'Intro to Graphs', concepts: [{ name: 'BFS', difficulty: 4 }], assessmentDates: [] },
        { name: 'Hashing', concepts: [{ name: 'Hash functions', difficulty: 3 }], assessmentDates: [] },
      ],
    };

    generateText.mockResolvedValueOnce(JSON.stringify(response));

    await parseModuleSupplement(moduleNames, 'textbook');

    const promptText = generateText.mock.calls[0][0].messages[0].content;
    expect(promptText).toContain('Intro to Graphs');
    expect(promptText).toContain('Hashing');
  });

  it('retries when first response is not valid JSON', async () => {
    const moduleNames = ['Module A'];
    const valid = {
      modules: [
        { name: 'Module A', concepts: [{ name: 'C1', difficulty: 2 }], assessmentDates: [] },
      ],
    };

    generateText
      .mockResolvedValueOnce('not valid json at all')
      .mockResolvedValueOnce(JSON.stringify(valid));

    const result = await parseModuleSupplement(moduleNames, 'content');

    expect(result.modules[0].name).toBe('Module A');
    expect(generateText).toHaveBeenCalledTimes(2);
  });

  it('normalises out-of-range difficulty values', async () => {
    const moduleNames = ['Module A'];
    const raw = {
      modules: [
        {
          name: 'Module A',
          concepts: [{ name: 'C1', difficulty: 99 }],
          assessmentDates: [],
        },
      ],
    };

    generateText.mockResolvedValueOnce(JSON.stringify(raw));

    const result = await parseModuleSupplement(moduleNames, 'content');
    expect(result.modules[0].concepts[0].difficulty).toBe(5);
  });
});

describe('chatSetup', () => {
  it('returns message and null preferences mid-conversation', async () => {
    generateText.mockResolvedValueOnce(JSON.stringify({ message: 'Which days?', preferences: null }));

    const result = await chatSetup(
      [{ role: 'user', content: 'Hello' }],
      { id: 'cs101', name: 'CS 101' },
      null
    );

    expect(result.message).toBe('Which days?');
    expect(result.preferences).toBeNull();
  });

  it('returns preferences object when setup is complete', async () => {
    const prefs = { availableDays: ['Monday'], dailyHours: 2, courseModes: { cs101: 'ahead' } };
    generateText.mockResolvedValueOnce(JSON.stringify({ message: 'All done!', preferences: prefs }));

    const result = await chatSetup(
      [{ role: 'user', content: 'Yes, that works.' }],
      { id: 'cs101', name: 'CS 101' },
      null
    );

    expect(result.preferences.availableDays).toEqual(['Monday']);
    expect(result.preferences.courseModes.cs101).toBe('ahead');
  });

  it('sends the whole conversation with the setup instructions as the system prompt', async () => {
    generateText.mockResolvedValueOnce(JSON.stringify({ message: 'Reply', preferences: null }));
    const messages = [
      { role: 'user', content: 'Hello' },
      { role: 'model', content: 'Hi there' },
      { role: 'user', content: 'Next question' },
    ];

    await chatSetup(messages, { id: 'cs101', name: 'CS 101' }, null);

    expect(generateText).toHaveBeenCalledWith({
      system: expect.stringContaining('"CS 101" (ID: cs101)'),
      messages,
    });
  });

  it('repeats the conversation with a stricter last message when retrying', async () => {
    generateText
      .mockResolvedValueOnce('not json')
      .mockResolvedValueOnce(JSON.stringify({ message: 'ok', preferences: null }));
    const history = [
      { role: 'user', content: 'Hello' },
      { role: 'model', content: 'Hi there' },
    ];

    await chatSetup([...history, { role: 'user', content: 'Mondays' }], null, null);

    const { messages } = generateText.mock.calls[1][0];
    expect(messages.slice(0, 2)).toEqual(history);
    expect(messages[2].content).toMatch(/^Mondays\n\nIMPORTANT: Respond ONLY with raw JSON/);
  });

  it('retries when first response is not valid JSON', async () => {
    generateText
      .mockResolvedValueOnce('not json')
      .mockResolvedValueOnce(JSON.stringify({ message: 'Retry!', preferences: null }));

    const result = await chatSetup(
      [{ role: 'user', content: 'Hello' }],
      { id: 'cs101', name: 'CS 101' },
      null
    );

    expect(result.message).toBe('Retry!');
    expect(generateText).toHaveBeenCalledTimes(2);
  });

  it('retries when first response fails schema validation', async () => {
    generateText
      .mockResolvedValueOnce(JSON.stringify({ message: 123 }))
      .mockResolvedValueOnce(JSON.stringify({ message: 'ok', preferences: null }));

    const result = await chatSetup(
      [{ role: 'user', content: 'Hello' }],
      { id: 'cs101', name: 'CS 101' },
      null
    );

    expect(result.message).toBe('ok');
    expect(generateText).toHaveBeenCalledTimes(2);
  });
});

describe('chatReschedule', () => {
  const prefs = {
    availableDays: ['Monday', 'Wednesday'],
    dailyHours: 2,
    courseModes: { 'cs101': 'on-pace' },
  };
  const summary = {
    totalTasks: 30,
    dateRange: { start: '2025-01-20', end: '2025-04-15' },
    upcoming: [],
  };

  it('returns message with action "none" mid-conversation', async () => {
    generateText.mockResolvedValueOnce(JSON.stringify({
          message: 'What would you like to change?',
          action: 'none',
          preferenceUpdates: null,
          rescheduleFromDate: null,
        }));

    const result = await chatReschedule(
      [{ role: 'user', content: "I'd like to adjust my schedule." }],
      prefs,
      summary,
    );

    expect(result.message).toBe('What would you like to change?');
    expect(result.action).toBe('none');
    expect(result.preferenceUpdates).toBeNull();
    expect(result.rescheduleFromDate).toBeNull();
  });

  it('returns action "reschedule" with a YYYY-MM-DD date when user missed days', async () => {
    generateText.mockResolvedValueOnce(JSON.stringify({
          message: 'Got it, rescheduling from Feb 10.',
          action: 'reschedule',
          preferenceUpdates: null,
          rescheduleFromDate: '2025-02-10',
        }));

    const result = await chatReschedule(
      [{ role: 'user', content: 'I missed last Monday and Tuesday.' }],
      prefs,
      summary,
    );

    expect(result.action).toBe('reschedule');
    expect(result.rescheduleFromDate).toBe('2025-02-10');
  });

  it('returns action "update_preferences" with a full preferenceUpdates object', async () => {
    const updatedPrefs = {
      availableDays: ['Monday', 'Tuesday', 'Thursday'],
      dailyHours: 3,
      courseModes: { 'cs101': 'ahead' },
    };
    generateText.mockResolvedValueOnce(JSON.stringify({
          message: 'Updated your availability.',
          action: 'update_preferences',
          preferenceUpdates: updatedPrefs,
          rescheduleFromDate: null,
        }));

    const result = await chatReschedule(
      [{ role: 'user', content: 'I can now study Tuesdays too.' }],
      prefs,
      summary,
    );

    expect(result.action).toBe('update_preferences');
    expect(result.preferenceUpdates.availableDays).toContain('Tuesday');
    expect(result.preferenceUpdates.dailyHours).toBe(3);
  });

  it('retries and succeeds when first response is not valid JSON', async () => {
    generateText
      .mockResolvedValueOnce('not json')
      .mockResolvedValueOnce(JSON.stringify({
            message: 'Retry response.',
            action: 'none',
            preferenceUpdates: null,
            rescheduleFromDate: null,
          }));

    const result = await chatReschedule(
      [{ role: 'user', content: 'Hello' }],
      prefs,
      summary,
    );

    expect(result.message).toBe('Retry response.');
    expect(generateText).toHaveBeenCalledTimes(2);
  });

  it('throws when action is "reschedule" but rescheduleFromDate is null', async () => {
    generateText
      .mockResolvedValueOnce(JSON.stringify({
            message: 'Let me reschedule.',
            action: 'reschedule',
            preferenceUpdates: null,
            rescheduleFromDate: null,
          }))
      .mockResolvedValueOnce(JSON.stringify({
            message: 'Let me reschedule.',
            action: 'reschedule',
            preferenceUpdates: null,
            rescheduleFromDate: null,
          }));

    await expect(
      chatReschedule(
        [{ role: 'user', content: 'Reschedule me.' }],
        prefs,
        summary,
      ),
    ).rejects.toThrow();
  });

  it('throws when action is "update_preferences" but preferenceUpdates is null', async () => {
    generateText
      .mockResolvedValueOnce(JSON.stringify({
            message: 'Updating preferences.',
            action: 'update_preferences',
            preferenceUpdates: null,
            rescheduleFromDate: null,
          }))
      .mockResolvedValueOnce(JSON.stringify({
            message: 'Updating preferences.',
            action: 'update_preferences',
            preferenceUpdates: null,
            rescheduleFromDate: null,
          }));

    await expect(
      chatReschedule(
        [{ role: 'user', content: 'Change my preferences.' }],
        prefs,
        summary,
      ),
    ).rejects.toThrow();
  });
});

describe('parseSyllabus', () => {
  const syllabus = {
    modules: [
      { name: 'M', concepts: [{ name: 'C', difficulty: 2 }], assessmentDates: [] },
    ],
  };

  it('returns the parsed modules from a fenced answer', async () => {
    generateText.mockResolvedValueOnce('```json\n' + JSON.stringify(syllabus) + '\n```');
    expect(await parseSyllabus('Week 1')).toEqual(syllabus);
    expect(generateText.mock.calls[0][0].messages[0].content).toContain('Week 1');
  });

  it('names a module the model left blank, since the review screen cannot', async () => {
    const blank = { modules: [syllabus.modules[0], { ...syllabus.modules[0], name: '  ' }] };
    generateText.mockResolvedValueOnce(JSON.stringify(blank));
    expect((await parseSyllabus('Week 1')).modules.map((m) => m.name)).toEqual(['M', 'Module 2']);
  });
});

describe('answers from different models', () => {
  const messages = [{ role: 'user', content: 'Hello' }];

  it.each([
    ['with', '<think>try {x}</think>'],
    ['without', 'try {x}</think>\n'],
  ])('ignores reasoning %s an opening tag before the answer', async (_label, reasoning) => {
    generateText.mockResolvedValueOnce(reasoning + '{"message":"Hi","preferences":null}');
    expect((await chatSetup(messages, null, null)).message).toBe('Hi');
    expect(generateText).toHaveBeenCalledTimes(1);
  });

  it('does not retry a provider error', async () => {
    generateText.mockRejectedValueOnce(new ProviderError('nope', 400));
    await expect(chatSetup(messages, null, null)).rejects.toThrow('nope');
    expect(generateText).toHaveBeenCalledTimes(1);
  });

  it.each(['', 'not json', '{"oops":', '{"message":1}'])(
    'explains two unusable answers: %j',
    async (answer) => {
      generateText.mockResolvedValue(answer);
      await expect(chatSetup(messages, null, null)).rejects.toMatchObject({
        status: 502,
        message:
          "The AI model didn't answer in the expected format. Try again, or choose a more capable model in Settings.",
      });
      expect(generateText).toHaveBeenCalledTimes(2);
    }
  );
});
