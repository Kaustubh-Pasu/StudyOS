// CORS stops other websites from reading answers, not from sending requests: a
// form on any page can post a file here without the browser asking first. Such
// requests carry the page's address in the Origin header, so it is checked before
// anything else is read.

// Where StudyOS's own pages are opened. Also used for CORS.
function allowedOrigins() {
  return process.env.FRONTEND_URL
    ? [process.env.FRONTEND_URL]
    : ['http://localhost:5173', 'http://localhost:3000'];
}

// True for a page this server sent itself (FRONTEND_DIST). Only the host is
// compared, because behind an HTTPS proxy this server can't see the "https".
function isSameHost(origin, host) {
  return URL.canParse(origin) && new URL(origin).host === host.toLowerCase();
}

// Browsers leave Origin out of ordinary page loads, and curl never sends it, so a
// request without one is accepted. "null" means the browser is hiding the origin,
// which any website can arrange, so it is refused like an unknown one.
function isAllowedOrigin(origin, host) {
  if (origin === undefined) return true;
  return allowedOrigins().includes(origin) || isSameHost(origin, host);
}

// Runs after localOnly, which has checked the Host header.
function ownPagesOnly(req, res, next) {
  if (isAllowedOrigin(req.headers.origin, req.headers.host)) return next();
  return res.status(403).json({
    error:
      'This request came from a page that is not part of StudyOS. If you open StudyOS ' +
      'at another address, set FRONTEND_URL to that address.',
  });
}

module.exports = { allowedOrigins, isAllowedOrigin, ownPagesOnly };
