const { isAllowedHost, localOnly } = require('../lib/localOnly');

it.each([
  'localhost',
  'localhost:3001',
  'LOCALHOST:3000',
  '127.0.0.1',
  '127.0.0.1:54321',
  '[::1]',
  '[::1]:3001',
])('accepts %s', (host) => {
  expect(isAllowedHost(host)).toBe(true);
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
  expect(isAllowedHost(host)).toBe(false);
});

describe('ALLOWED_HOSTS', () => {
  afterEach(() => {
    delete process.env.ALLOWED_HOSTS;
  });

  it('allows exactly the names listed, on any port, ignoring case, spaces and empty entries', () => {
    process.env.ALLOWED_HOSTS = ' StudyOS.home ,, 192.168.1.20,[fd00::1]';
    for (const host of ['studyos.home', 'STUDYOS.home:3001', '192.168.1.20:3001', '[fd00::1]:3001']) {
      expect(isAllowedHost(host)).toBe(true);
    }
    for (const host of ['evil.example', 'a.studyos.home', 'studyos.home.evil.example', 'studyos.home:x', '']) {
      expect(isAllowedHost(host)).toBe(false);
    }
  });

  it('still allows this computer', () => {
    process.env.ALLOWED_HOSTS = 'studyos.home';
    expect(isAllowedHost('localhost:3001')).toBe(true);
  });

  it.each(['*', '*.example', '.example', '', ' , '])('has no wildcards: %j allows nothing extra', (value) => {
    process.env.ALLOWED_HOSTS = value;
    for (const host of ['*', '*.example', '.example', 'evil.example', '', undefined]) {
      expect(isAllowedHost(host)).toBe(false);
    }
  });
});

it('tells someone running their own server what to set, without repeating the host', () => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  localOnly({ headers: { host: 'evil.example' } }, res, next);
  expect(res.status).toHaveBeenCalledWith(403);
  const { error } = res.json.mock.calls[0][0];
  expect(error).toContain('ALLOWED_HOSTS');
  expect(error).not.toContain('evil.example');
  expect(next).not.toHaveBeenCalled();
});
