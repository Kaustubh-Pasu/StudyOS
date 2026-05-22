jest.mock('@google/generative-ai');

// Set up implementation before gemini.js loads (genAI is created at module level)
const mockGenerateContent = jest.fn();
const { GoogleGenerativeAI } = require('@google/generative-ai');
GoogleGenerativeAI.mockImplementation(() => ({
  getGenerativeModel: () => ({ generateContent: mockGenerateContent }),
}));

const { parseModuleSupplement } = require('../services/gemini');

beforeEach(() => {
  mockGenerateContent.mockReset();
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
