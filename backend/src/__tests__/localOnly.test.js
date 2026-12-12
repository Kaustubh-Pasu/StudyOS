const { isLocalHost } = require('../lib/localOnly');

it.each([
  'localhost',
  'localhost:3001',
  'LOCALHOST:3000',
  '127.0.0.1',
  '127.0.0.1:54321',
  '[::1]',
  '[::1]:3001',
])('accepts %s', (host) => {
  expect(isLocalHost(host)).toBe(true);
});

it.each([
  undefined,
  '',
  'evil.example',
  'evil.example:3001',
  'localhost.evil.example',
  'evil.localhost',
  'localhost@evil.example',
  'evil.example/localhost',
  'evil.example#localhost',
  'localhost:3001:3001',
  'localhost:',
  'localhost:abc',
  '127.0.0.1.evil.example',
  '127.0.0.2',
  '::1',
  '192.168.1.20:3001',
])('refuses %s', (host) => {
  expect(isLocalHost(host)).toBe(false);
});
