import { EarningsYear } from './EarningsYear';

describe('A year a host reads their earnings for, written YYYY (ADR 50)', () => {
  it('accepts four digits and gives the year as its range of UTC instants', () => {
    const year = EarningsYear.create('2026');

    expect(year.isSuccess()).toBe(true);
    if (year.isSuccess()) {
      expect(year.data.fromInstant).toBe('2026-01-01T00:00:00.000Z');
      expect(year.data.toInstant).toBe('2027-01-01T00:00:00.000Z');
    }
  });

  it.each([['26'], ['20261'], ['2026-01'], ['abcd'], ['0999'], ['9999'], [''], [2026], [undefined], [null]])(
    'refuses %p, which is not a year written YYYY',
    raw => {
      expect(EarningsYear.create(raw).isFailure()).toBe(true);
    },
  );
});
