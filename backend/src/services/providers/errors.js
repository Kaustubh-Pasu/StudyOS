// An AI provider failure whose message is safe to show to the user.
// Routes send `status` and `message` straight to the frontend. `providerStatus` is the
// HTTP status of the provider's own answer, when it refused a request for a reason that
// StudyOS doesn't recognize.
class ProviderError extends Error {
  constructor(message, status = 502, providerStatus = undefined) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
    this.providerStatus = providerStatus;
  }
}

module.exports = { ProviderError };
