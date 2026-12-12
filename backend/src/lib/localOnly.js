// There is no login, so StudyOS must only answer pages opened on this computer.
// A malicious site can point its own domain name at 127.0.0.1 (DNS rebinding),
// and the browser then treats the backend as part of that site, so CORS does not
// help. The Host header still carries the site's name, which gives it away.

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

function isLocalHost(host) {
  return typeof host === 'string' && LOCAL_HOST.test(host);
}

function localOnly(req, res, next) {
  if (isLocalHost(req.headers.host)) return next();
  return res.status(403).json({ error: 'Open StudyOS at localhost or 127.0.0.1.' });
}

module.exports = { isLocalHost, localOnly };
