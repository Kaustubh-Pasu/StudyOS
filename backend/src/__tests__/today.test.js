const { resolveToday } = require('../lib/today');
const { RequestError } = require('../lib/errors');
const { toLocalDate } = require('../lib/dates');

describe('resolveToday', () => {
  it("uses the server's local date when none is sent", () => {
    expect(resolveToday(undefined)).toBe(toLocalDate(new Date()));
  });

  it('returns a valid date unchanged', () => {
    expect(resolveToday('2026-02-28')).toBe('2026-02-28');
    expect(resolveToday('2028-02-29')).toBe('2028-02-29');
  });

  it.each(['2026-02-30', '2026-13-01', '07/06/2026', 'today', '', null, 20260706, ['2026-07-06']])(
    'rejects %p with a 400 RequestError',
    (value) => {
      expect(() => resolveToday(value)).toThrow(RequestError);
      try {
        resolveToday(value);
      } catch (err) {
        expect(err.status).toBe(400);
      }
    }
  );
});
