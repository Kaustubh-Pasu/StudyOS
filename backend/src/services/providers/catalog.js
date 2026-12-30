// Every AI provider StudyOS supports, as plain data.
//
// To add one that speaks the OpenAI chat format, add an entry here with
// adapter 'openaiStyle'. Nothing else needs to change.
//
//   keyMode      'required' | 'optional' | 'none'
//   urlEditable  whether the user can change the server URL
//   jsonMode     openaiStyle only: server accepts response_format json_object
//   images       how StudyOS finds out whether the model reads images:
//                'ask'    ask the provider first (the adapter's readsImages)
//                'send'   send them; the provider refuses what a model can't read
//                'check'  send them with a number to read back (services/imageCheck.js),
//                         because any server can be behind the URL
//   env          environment variables that provide fallback values
const PROVIDERS = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    adapter: 'gemini',
    keyMode: 'required',
    urlEditable: false,
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    images: 'send',
    env: { apiKey: 'GEMINI_API_KEY', model: 'GEMINI_MODEL' },
  },
  {
    id: 'openai',
    label: 'OpenAI',
    adapter: 'openaiStyle',
    keyMode: 'required',
    urlEditable: false,
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: '',
    jsonMode: true,
    images: 'send',
    env: { apiKey: 'OPENAI_API_KEY' },
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    adapter: 'anthropic',
    keyMode: 'required',
    urlEditable: false,
    baseUrl: 'https://api.anthropic.com',
    defaultModel: '',
    images: 'ask',
    env: { apiKey: 'ANTHROPIC_API_KEY' },
  },
  {
    id: 'mistral',
    label: 'Mistral',
    adapter: 'openaiStyle',
    keyMode: 'required',
    urlEditable: false,
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: '',
    jsonMode: true,
    images: 'ask',
    env: { apiKey: 'MISTRAL_API_KEY' },
  },
  {
    id: 'ollama',
    label: 'Local (Ollama)',
    adapter: 'ollama',
    keyMode: 'none',
    urlEditable: true,
    baseUrl: 'http://localhost:11434',
    defaultModel: '',
    images: 'ask',
    env: { baseUrl: 'OLLAMA_BASE_URL' },
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    adapter: 'openaiStyle',
    keyMode: 'none',
    urlEditable: true,
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: '',
    jsonMode: false,
    images: 'ask',
    env: { baseUrl: 'LMSTUDIO_BASE_URL' },
  },
  {
    id: 'openai-compatible',
    label: 'OpenAI-compatible',
    adapter: 'openaiStyle',
    keyMode: 'optional',
    urlEditable: true,
    baseUrl: '',
    defaultModel: '',
    jsonMode: false,
    images: 'check',
    env: { apiKey: 'OPENAI_COMPATIBLE_API_KEY', baseUrl: 'OPENAI_COMPATIBLE_BASE_URL' },
  },
];

// The only provider before there was a choice. An install that sets nothing but its key in
// the environment keeps using it; any other install has to choose a provider.
const LEGACY_PROVIDER = 'gemini';

function getProvider(id) {
  return PROVIDERS.find((p) => p.id === id) || null;
}

module.exports = { PROVIDERS, LEGACY_PROVIDER, getProvider };
