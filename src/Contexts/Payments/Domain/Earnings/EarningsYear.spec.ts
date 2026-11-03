import { EarningsYear } from '@Contexts/Payments/Domain/Earnings/EarningsYear';
import { EarningsYearInvalid } from '@Contexts/Payments/Domain/Earnings/EarningsExceptions';

describe('EarningsYear', () => {
  it('is the days from the first of January up to the first of the next year', () => {
    const year = EarningsYear.from('2026');
    expect(year.isSuccess()).toBe(true);
    expect(year.data).toMatchObject({ year: '2026', from: '2026-01-01', to: '2027-01-01' });
  });

  it.each(['26', '2026-01', '2026a', '', ' 2026', '2026 '])('refuses %j, which is not a year written YYYY', raw => {
    const year = EarningsYear.from(raw);
    expect(year.isFailure()).toBe(true);
    expect(year.error).toBeInstanceOf(EarningsYearInvalid);
  });
});
