// There is no login, so by default StudyOS only answers pages opened on this
// computer. A malicious site can point its own domain name at 127.0.0.1 (DNS
// rebinding), and the browser then treats the backend as part of that site, so
// CORS does not help. The Host header still carries the site's name, which
// gives it away.

const LOCAL_NAMES = ['localhost', '127.0.0.1', '[::1]'];
const HOST_NAME = /^([a-z0-9][a-z0-9.-]*|\[[0-9a-f:.]+\])$/;

// Extra names for people who run StudyOS on their own server, from the
// comma-separated ALLOWED_HOSTS. Only exact names count: an entry that isn't a
// host name, such as "*", is ignored.
function extraNames() {
  return (process.env.ALLOWED_HOSTS || '')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter((name) => HOST_NAME.test(name));
}

function isAllowedHost(host) {
  if (typeof host !== 'string') return false;
  const name = host.toLowerCase().replace(/:\d+$/, '');
  return LOCAL_NAMES.includes(name) || extraNames().includes(name);
}

function localOnly(req, res, next) {
  if (isAllowedHost(req.headers.host)) return next();
  return res.status(403).json({
    error:
      'Open StudyOS at localhost or 127.0.0.1. If you run it on your own server, ' +
      'add its host name to ALLOWED_HOSTS.',
  });
}

module.exports = { isAllowedHost, localOnly };
