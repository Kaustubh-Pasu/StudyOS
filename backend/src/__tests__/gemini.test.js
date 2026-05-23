jest.mock('@google/generative-ai');

const mockGenerateContent = jest.fn();
const mockSendMessage = jest.fn();
const mockStartChat = jest.fn(() => ({ sendMessage: mockSendMessage }));

const { GoogleGenerativeAI } = require('@google/generative-ai');
GoogleGenerativeAI.mockImplementation(() => ({
  getGenerativeModel: () => ({
    generateContent: mockGenerateContent,
    startChat: mockStartChat,
  }),
}));

const { parseModuleSupplement, chatSetup } = require('../services/gemini');

beforeEach(() => {
  mockGenerateContent.mockReset();
  mockSendMessage.mockReset();
  mockStartChat.mockReset();
  mockStartChat.mockImplementation(() => ({ sendMessage: mockSendMessage }));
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
