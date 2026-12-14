const { allowedOrigins, isAllowedOrigin } = require('../lib/ownPagesOnly');

const HOST = 'localhost:3001';
const ORIGINAL_URL = process.env.FRONTEND_URL;

beforeEach(() => {
  delete process.env.FRONTEND_URL;
});
afterAll(() => {
  if (ORIGINAL_URL !== undefined) process.env.FRONTEND_URL = ORIGINAL_URL;
});

it.each([
  ['no Origin, as from curl', undefined, HOST],
  ['the dev server', 'http://localhost:5173', HOST],
  ['the Docker frontend', 'http://localhost:3000', HOST],
  ['a page the backend serves itself', 'http://127.0.0.1:54321', '127.0.0.1:54321'],
  ['the same on your own server', 'http://studyos.home', 'StudyOS.home'],
  ['the same behind an HTTPS proxy', 'https://studyos.home', 'studyos.home'],
  ['an HTTPS proxy that adds the usual port', 'https://studyos.home', 'studyos.home:443'],
  ['an HTTP proxy that adds the usual port', 'http://studyos.home', 'studyos.home:80'],
])('accepts %s', (_what, origin, host) => {
  expect(isAllowedOrigin(origin, host)).toBe(true);
});

it.each([
  ['another website', 'http://evil.example'],
  ['a hidden origin', 'null'],
  ['an empty origin', ''],
  ['another program on this computer', 'http://localhost:8080'],
  ['another name for this computer', 'http://127.0.0.1:3001'],
  ['a longer name', 'http://localhost:3000.evil.example'],
  ['something that is not an origin', 'localhost:3001'],
])('refuses %s', (_what, origin) => {
  expect(isAllowedOrigin(origin, HOST)).toBe(false);
});

it('does not mistake a port for the usual one of another protocol', () => {
  expect(isAllowedOrigin('http://studyos.home', 'studyos.home:443')).toBe(false);
  expect(isAllowedOrigin('https://studyos.home', 'studyos.home:80')).toBe(false);
});

it('uses FRONTEND_URL instead of the usual addresses', () => {
  process.env.FRONTEND_URL = 'http://studyos.home:3000';
  expect(allowedOrigins()).toEqual(['http://studyos.home:3000']);
  expect(isAllowedOrigin('http://studyos.home:3000', 'studyos.home:3001')).toBe(true);
  expect(isAllowedOrigin('http://localhost:3000', HOST)).toBe(false);
});
