const { ProviderError } = require('../services/providers/errors');

// A problem with what the caller sent. Routes turn it into a response with
// `status` and `{ error: message }`.
class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'RequestError';
    this.status = status;
  }
}

// Sends the response for an error caught in a route: a RequestError and a
// ProviderError keep their own status and message, anything else is hidden behind
// `fallback`. Only the caller's own mistakes are not logged.
function sendError(res, err, label, fallback) {
  if (err instanceof RequestError) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(`${label}:`, err);
  if (err instanceof ProviderError) {
    return res.status(err.status).json({ error: err.message });
  }
  return res.status(500).json({ error: fallback });
}

module.exports = { RequestError, sendError };
