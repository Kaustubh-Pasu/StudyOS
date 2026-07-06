const os = require('os');
const fs = require('fs');
const path = require('path');

// gemini.js resolves its API key/model per call from settings.json (via
// DATA_DIR) with a fallback to env vars — isolate DATA_DIR so that lookup
// never touches the real data dir, and set a dummy env key so the existing
// tests below (which don't care about key resolution itself) keep working
// exactly as before. The dedicated "key resolution" describe block further
// down exercises the settings.json / env var / default precedence directly.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-gemini-test-'));
process.env.DATA_DIR = tmpDir;
process.env.GEMINI_API_KEY = 'test-api-key';

jest.mock('@google/generative-ai');

const mockGenerateContent = jest.fn();
const mockSendMessage = jest.fn();
const mockStartChat = jest.fn(() => ({ sendMessage: mockSendMessage }));
const mockGetGenerativeModel = jest.fn(() => ({
  generateContent: mockGenerateContent,
  startChat: mockStartChat,
}));

const { GoogleGenerativeAI } = require('@google/generative-ai');
GoogleGenerativeAI.mockImplementation(() => ({
  getGenerativeModel: mockGetGenerativeModel,
}));

const { parseModuleSupplement, chatSetup, chatReschedule } = require('../services/gemini');

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true });
});

beforeEach(() => {
  mockGenerateContent.mockReset();
  mockSendMessage.mockReset();
  mockStartChat.mockReset();
  mockStartChat.mockImplementation(() => ({ sendMessage: mockSendMessage }));
  mockGetGenerativeModel.mockClear();
  GoogleGenerativeAI.mockClear();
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

    mockGenerateContent.mockResolvedValueOnce({
      response: { text: () => JSON.stringify(expected) },
    });

    const result = await parseModuleSupplement(moduleNames, 'textbook content');

    expect(result.modules).toHaveLength(1);
    expect(result.modules[0].name).toBe('Module A');
    expect(result.modules[0].concepts[0].name).toBe('Concept 1');
    expect(result.modules[0].assessmentDates).toEqual([]);
  });

  it('includes module names in the prompt sent to Gemini', async () => {
    const moduleNames = ['Intro to Graphs', 'Hashing'];
    const response = {
      modules: [
        { name: 'Intro to Graphs', concepts: [{ name: 'BFS', difficulty: 4 }], assessmentDates: [] },
        { name: 'Hashing', concepts: [{ name: 'Hash functions', difficulty: 3 }], assessmentDates: [] },
      ],
    };

    mockGenerateContent.mockResolvedValueOnce({
      response: { text: () => JSON.stringify(response) },
    });

    await parseModuleSupplement(moduleNames, 'textbook');

    const promptText = mockGenerateContent.mock.calls[0][0];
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

    mockGenerateContent
      .mockResolvedValueOnce({ response: { text: () => 'not valid json at all' } })
      .mockResolvedValueOnce({ response: { text: () => JSON.stringify(valid) } });

    const result = await parseModuleSupplement(moduleNames, 'content');

    expect(result.modules[0].name).toBe('Module A');
    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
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

    mockGenerateContent.mockResolvedValueOnce({
      response: { text: () => JSON.stringify(raw) },
    });

    const result = await parseModuleSupplement(moduleNames, 'content');
    expect(result.modules[0].concepts[0].difficulty).toBe(5);
  });
});

describe('chatSetup', () => {
  it('returns message and null preferences mid-conversation', async () => {
    mockSendMessage.mockResolvedValueOnce({
      response: { text: () => JSON.stringify({ message: 'Which days?', preferences: null }) },
    });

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
    mockSendMessage.mockResolvedValueOnce({
      response: { text: () => JSON.stringify({ message: 'All done!', preferences: prefs }) },
    });

    const result = await chatSetup(
      [{ role: 'user', content: 'Yes, that works.' }],
      { id: 'cs101', name: 'CS 101' },
      null
    );

    expect(result.preferences.availableDays).toEqual(['Monday']);
    expect(result.preferences.courseModes.cs101).toBe('ahead');
  });

  it('passes prior messages as history and last message via sendMessage', async () => {
    mockSendMessage.mockResolvedValueOnce({
      response: { text: () => JSON.stringify({ message: 'Reply', preferences: null }) },
    });

    const messages = [
      { role: 'user', content: 'Hello' },
      { role: 'model', content: 'Hi there' },
      { role: 'user', content: 'Next question' },
    ];

    await chatSetup(messages, { id: 'cs101', name: 'CS 101' }, null);

    expect(mockStartChat).toHaveBeenCalledWith({
      history: [
        { role: 'user', parts: [{ text: 'Hello' }] },
        { role: 'model', parts: [{ text: 'Hi there' }] },
      ],
    });
    expect(mockSendMessage).toHaveBeenCalledWith('Next question');
  });

  it('retries when first response is not valid JSON', async () => {
    mockSendMessage
      .mockResolvedValueOnce({ response: { text: () => 'not json' } })
      .mockResolvedValueOnce({
        response: { text: () => JSON.stringify({ message: 'Retry!', preferences: null }) },
      });

    const result = await chatSetup(
      [{ role: 'user', content: 'Hello' }],
      { id: 'cs101', name: 'CS 101' },
      null
    );

    expect(result.message).toBe('Retry!');
    expect(mockSendMessage).toHaveBeenCalledTimes(2);
  });

  it('retries when first response fails schema validation', async () => {
    mockSendMessage
      .mockResolvedValueOnce({ response: { text: () => JSON.stringify({ message: 123 }) } })
      .mockResolvedValueOnce({
        response: { text: () => JSON.stringify({ message: 'ok', preferences: null }) },
      });

    const result = await chatSetup(
      [{ role: 'user', content: 'Hello' }],
      { id: 'cs101', name: 'CS 101' },
      null
    );

    expect(result.message).toBe('ok');
    expect(mockSendMessage).toHaveBeenCalledTimes(2);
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
    mockSendMessage.mockResolvedValueOnce({
      response: {
        text: () => JSON.stringify({
          message: 'What would you like to change?',
          action: 'none',
          preferenceUpdates: null,
          rescheduleFromDate: null,
        }),
      },
    });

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
    mockSendMessage.mockResolvedValueOnce({
      response: {
        text: () => JSON.stringify({
          message: 'Got it, rescheduling from Feb 10.',
          action: 'reschedule',
          preferenceUpdates: null,
          rescheduleFromDate: '2025-02-10',
        }),
      },
    });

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
    mockSendMessage.mockResolvedValueOnce({
      response: {
        text: () => JSON.stringify({
          message: 'Updated your availability.',
          action: 'update_preferences',
          preferenceUpdates: updatedPrefs,
          rescheduleFromDate: null,
        }),
      },
    });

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
    mockSendMessage
      .mockResolvedValueOnce({ response: { text: () => 'not json' } })
      .mockResolvedValueOnce({
        response: {
          text: () => JSON.stringify({
            message: 'Retry response.',
            action: 'none',
            preferenceUpdates: null,
            rescheduleFromDate: null,
          }),
        },
      });

    const result = await chatReschedule(
      [{ role: 'user', content: 'Hello' }],
      prefs,
      summary,
    );

    expect(result.message).toBe('Retry response.');
    expect(mockSendMessage).toHaveBeenCalledTimes(2);
  });

  it('throws when action is "reschedule" but rescheduleFromDate is null', async () => {
    mockSendMessage
      .mockResolvedValueOnce({
        response: {
          text: () => JSON.stringify({
            message: 'Let me reschedule.',
            action: 'reschedule',
            preferenceUpdates: null,
            rescheduleFromDate: null,
          }),
        },
      })
      .mockResolvedValueOnce({
        response: {
          text: () => JSON.stringify({
            message: 'Let me reschedule.',
            action: 'reschedule',
            preferenceUpdates: null,
            rescheduleFromDate: null,
          }),
        },
      });

    await expect(
      chatReschedule(
        [{ role: 'user', content: 'Reschedule me.' }],
        prefs,
        summary,
      ),
    ).rejects.toThrow();
  });

  it('throws when action is "update_preferences" but preferenceUpdates is null', async () => {
    mockSendMessage
      .mockResolvedValueOnce({
        response: {
          text: () => JSON.stringify({
            message: 'Updating preferences.',
            action: 'update_preferences',
            preferenceUpdates: null,
            rescheduleFromDate: null,
          }),
        },
      })
      .mockResolvedValueOnce({
        response: {
          text: () => JSON.stringify({
            message: 'Updating preferences.',
            action: 'update_preferences',
            preferenceUpdates: null,
            rescheduleFromDate: null,
          }),
        },
      });

    await expect(
      chatReschedule(
        [{ role: 'user', content: 'Change my preferences.' }],
        prefs,
        summary,
      ),
    ).rejects.toThrow();
  });
});

// ── Gemini key/model resolution (lazy, per-call — see Contract C4) ─────────
//
// These tests exercise the new resolution logic added to gemini.js directly
// (settings.json vs. GEMINI_API_KEY/GEMINI_MODEL env vars vs. defaults),
// using parseModuleSupplement as a vehicle since getModel()/resolveApiKey()/
// resolveModelName() are intentionally not exported (module.exports still
// lists only the four public functions).
describe('Gemini key/model resolution', () => {
  const settingsPath = path.join(tmpDir, 'settings.json');

  afterEach(() => {
    if (fs.existsSync(settingsPath)) fs.rmSync(settingsPath);
    delete process.env.GEMINI_MODEL;
    process.env.GEMINI_API_KEY = 'test-api-key';
  });

  it('throws a status-400 error when no key is available from settings.json or env', async () => {
    delete process.env.GEMINI_API_KEY;

    await expect(parseModuleSupplement(['Module A'], 'content')).rejects.toThrow(
      'Gemini API key not set. Add it in Settings.'
    );
    await expect(parseModuleSupplement(['Module A'], 'content')).rejects.toMatchObject({
      status: 400,
    });
  });

  it('prefers settings.json geminiApiKey over the env var', async () => {
    fs.writeFileSync(settingsPath, JSON.stringify({ geminiApiKey: 'from-settings' }));
    mockGenerateContent.mockResolvedValueOnce({
      response: { text: () => JSON.stringify({ modules: [] }) },
    });

    await parseModuleSupplement(['Module A'], 'content');

    expect(GoogleGenerativeAI.mock.calls.at(-1)[0]).toBe('from-settings');
  });

  it('falls back to GEMINI_API_KEY when settings.json has no key', async () => {
    mockGenerateContent.mockResolvedValueOnce({
      response: { text: () => JSON.stringify({ modules: [] }) },
    });

    await parseModuleSupplement(['Module A'], 'content');

    expect(GoogleGenerativeAI.mock.calls.at(-1)[0]).toBe('test-api-key');
  });

  it('resolves the model as settings.json.model > GEMINI_MODEL env > default', async () => {
    mockGenerateContent.mockResolvedValue({
      response: { text: () => JSON.stringify({ modules: [] }) },
    });

    // 1. Nothing configured — falls back to the hardcoded default.
    await parseModuleSupplement(['Module A'], 'content');
    expect(mockGetGenerativeModel.mock.calls.at(-1)[0].model).toBe('gemini-2.5-flash');

    // 2. GEMINI_MODEL env var overrides the default.
    process.env.GEMINI_MODEL = 'env-model';
    await parseModuleSupplement(['Module A'], 'content');
    expect(mockGetGenerativeModel.mock.calls.at(-1)[0].model).toBe('env-model');

    // 3. settings.json.model overrides the env var.
    fs.writeFileSync(settingsPath, JSON.stringify({ model: 'settings-model' }));
    await parseModuleSupplement(['Module A'], 'content');
    expect(mockGetGenerativeModel.mock.calls.at(-1)[0].model).toBe('settings-model');
  });
});
