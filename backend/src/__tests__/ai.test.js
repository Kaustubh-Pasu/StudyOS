jest.mock('../services/providers');

const crypto = require('crypto');
const { generateText, needsImageCheck } = require('../services/providers');
const { ProviderError } = require('../services/providers/errors');
const {
  parseSyllabus,
  parseAdditionalFile,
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

describe('parseAdditionalFile', () => {
  const OUTLINE = 'M1 Recursion\n  T1 Base cases';
  const answer = (fields) =>
    JSON.stringify({ topics: [{ match: null, module: 'M1', name: 'Memoization', difficulty: 4 }], ...fields });
  const promptOf = (call) => generateText.mock.calls[call][0].messages[0].content;

  it('sends the outline and the material, and returns the answer', async () => {
    generateText.mockResolvedValueOnce(answer({ newModules: [], dates: [] }));

    const result = await parseAdditionalFile(OUTLINE, { text: 'Week 5 slides' });

    expect(result.topics).toEqual([{ match: null, module: 'M1', name: 'Memoization', difficulty: 4 }]);
    expect(promptOf(0)).toContain(OUTLINE);
    expect(promptOf(0)).toContain('Week 5 slides');
  });

  it('accepts missing lists and corrects the difficulty', async () => {
    generateText.mockResolvedValueOnce(
      JSON.stringify({ topics: [{ name: 'A', difficulty: 9 }, { name: 'B' }, { name: 'C', difficulty: '2' }] })
    );
    const result = await parseAdditionalFile(OUTLINE, { text: 'x' });
    expect(result.topics.map((t) => t.difficulty)).toEqual([5, 3, 2]);
    expect(result).toMatchObject({ newModules: [], dates: [] });
  });

  it.each([
    ['text', 'Here are the topics'],
    ['no topics', '{"dates":[]}'],
    ['a topic without a name', '{"topics":[{"match":"T1"}]}'],
    ['a topic that is null', '{"topics":[null]}'],
  ])('asks once more after %s, with the outline and the material', async (_what, bad) => {
    generateText.mockResolvedValueOnce(bad).mockResolvedValueOnce(answer());

    expect((await parseAdditionalFile(OUTLINE, { text: 'Week 5 slides' })).topics).toHaveLength(1);

    expect(generateText).toHaveBeenCalledTimes(2);
    expect(promptOf(1)).toContain(OUTLINE);
    expect(promptOf(1)).toContain('Week 5 slides');
  });

  it('does not ask again after a provider error', async () => {
    generateText.mockRejectedValueOnce(new ProviderError('Bad key.', 400));
    await expect(parseAdditionalFile(OUTLINE, { text: 'x' })).rejects.toThrow('Bad key.');
    expect(generateText).toHaveBeenCalledTimes(1);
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
    expect(await parseSyllabus({ text: 'Week 1' })).toEqual(syllabus);
    expect(generateText.mock.calls[0][0].messages[0].content).toContain('Week 1');
  });

  it('names a module the model left blank, since the review screen cannot', async () => {
    const blank = { modules: [syllabus.modules[0], { ...syllabus.modules[0], name: '  ' }] };
    generateText.mockResolvedValueOnce(JSON.stringify(blank));
    expect((await parseSyllabus({ text: 'Week 1' })).modules.map((m) => m.name)).toEqual(['M', 'Module 2']);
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

describe('photos', () => {
  const photo = (data) => ({ mimeType: 'image/jpeg', width: 100, height: 100, data });
  const document = {
    fileNames: ['IMG_1.jpg', 'IMG_2.heic'],
    images: [photo('AAA'), photo('BBB')],
  };
  const answer = (fields) =>
    JSON.stringify({ modules: [{ name: 'M', concepts: [{ name: 'C', difficulty: 2 }] }], ...fields });
  const sent = (call) => generateText.mock.calls[call][0].messages[0];

  beforeEach(() => {
    needsImageCheck.mockReturnValue(false);
  });

  it('sends them in order, and again when it asks once more', async () => {
    generateText.mockResolvedValueOnce('no').mockResolvedValueOnce(answer());
    const result = await parseSyllabus(document);
    expect(result.modules).toHaveLength(1);
    expect(result.unreadableImages).toEqual([]);
    for (const call of [0, 1]) {
      expect(sent(call).images).toEqual(document.images);
      expect(sent(call).content).toContain('photos 1 to 2');
      expect(sent(call).content).not.toContain('checkNumber');
    }
  });

  it('sends them with the outline for an added file', async () => {
    generateText.mockResolvedValueOnce(JSON.stringify({ topics: [], unreadableImages: [1] }));
    const result = await parseAdditionalFile('M1 Recursion', document);
    expect(sent(0).content).toContain('M1 Recursion');
    expect(sent(0).images).toHaveLength(2);
    expect(result).toEqual({ topics: [], newModules: [], dates: [], unreadableImages: ['IMG_1.jpg'] });
  });

  it('names a photo that the model could not read', async () => {
    generateText.mockResolvedValueOnce(answer({ unreadableImages: ['2', 7, null, 'x'] }));
    expect((await parseSyllabus(document)).unreadableImages).toEqual(['IMG_2.heic']);
  });

  it.each([
    [document, [1, 2], 'None of these photos could be read. Take sharper ones, or paste the text instead.'],
    [{ fileNames: ['a.jpg'], images: [photo('AAA')] }, [1],
      "This photo couldn't be read. Take a sharper one, or paste the text instead."],
  ])('refuses a set without a readable photo', async (set, unreadableImages, message) => {
    generateText.mockResolvedValueOnce(answer({ unreadableImages }));
    await expect(parseSyllabus(set)).rejects.toMatchObject({ status: 400, message });
  });

  describe('for a server that may not read images', () => {
    beforeEach(() => {
      needsImageCheck.mockReturnValue(true);
      jest.spyOn(crypto, 'randomInt').mockReturnValue(4821);
    });

    it.each(['4821', 4821, ' 4821 '])('accepts the right number: %j', async (checkNumber) => {
      generateText.mockResolvedValueOnce(answer({ checkNumber }));
      const result = await parseSyllabus(document);
      expect(result).not.toHaveProperty('checkNumber');
      expect(sent(0).images).toHaveLength(3);
      expect(sent(0).images.slice(0, 2)).toEqual(document.images);
      expect(sent(0).content).toContain('checkNumber');
      expect(sent(0).content).not.toContain('4821');
    });

    it.each(['1234', '', null, undefined])('discards an answer with %j, without asking again', async (checkNumber) => {
      generateText.mockResolvedValue(answer({ checkNumber }));
      await expect(parseSyllabus(document)).rejects.toThrow(
        "StudyOS couldn't confirm that this model can read images."
      );
      expect(generateText).toHaveBeenCalledTimes(1);
    });
  });
});
