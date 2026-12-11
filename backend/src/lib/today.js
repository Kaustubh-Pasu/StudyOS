const { RequestError } = require('./errors');
const { isValidDate, toLocalDate } = require('./dates');

// The date the browser says it is, as YYYY-MM-DD. When the browser sent none,
// the server's local date is used. A value that is not a real date is a
// RequestError, so a typo can never plan the whole semester from the wrong day.
function resolveToday(value) {
  if (value === undefined) return toLocalDate(new Date());
  if (!isValidDate(value)) {
    throw new RequestError('today must be a real date written as YYYY-MM-DD.');
  }
  return value;
}

module.exports = { resolveToday };
