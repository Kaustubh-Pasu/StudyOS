// An AI provider failure whose message is safe to show to the user.
// Routes send `status` and `message` straight to the frontend.
class ProviderError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }
}

module.exports = { ProviderError };
