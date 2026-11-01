import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';

describe('NightRange', () => {
  it('names each night from the first up to the night before the end, in date order', () => {
    const range = NightRange.create({ from: '2026-07-30', to: '2026-08-02' });
    expect(range.isSuccess()).toBe(true);
    expect(range.data?.nights()).toEqual(['2026-07-30', '2026-07-31', '2026-08-01']);
  });

  it('accepts exactly one night and exactly 365 nights', () => {
    expect(NightRange.create({ from: '2026-07-01', to: '2026-07-02' }).data?.nights()).toEqual(['2026-07-01']);
    expect(NightRange.create({ from: '2026-01-01', to: '2027-01-01' }).data?.nights()).toHaveLength(365);
  });

  it.each([
    ['no night', '2026-07-01', '2026-07-01', 'NoNightInRange'],
    ['an end before the start', '2026-07-05', '2026-07-01', 'NoNightInRange'],
    ['366 nights', '2026-01-01', '2027-01-02', 'TooManyNights'],
    ['a day that does not exist', '2026-02-30', '2026-03-02', 'InvalidNightDate'],
    ['a day not written YYYY-MM-DD', '2026-7-1', '2026-07-02', 'InvalidNightDate'],
  ])('refuses %s', (_, from, to, type) => {
    const range = NightRange.create({ from, to });
    expect(range.isFailure()).toBe(true);
    expect(range.error?.type).toBe(type);
  });
});
