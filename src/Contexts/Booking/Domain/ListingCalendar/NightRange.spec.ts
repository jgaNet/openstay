import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';

describe('NightRange', () => {
  it('lists the nights from the first day up to the night before the last, in date order', () => {
    const range = NightRange.from({ from: '2027-02-27', to: '2027-03-02' });

    expect(range.isSuccess() && range.data.nights).toEqual(['2027-02-27', '2027-02-28', '2027-03-01']);
  });

  it('takes a range of one night, and one of 365 nights', () => {
    const one = NightRange.from({ from: '2027-03-01', to: '2027-03-02' });
    const full = NightRange.from({ from: '2027-01-01', to: '2028-01-01' });

    expect(one.isSuccess() && one.data.nights).toEqual(['2027-03-01']);
    expect(full.isSuccess() && full.data.nights.length).toBe(365);
  });

  it('refuses a range with no night, naming the rule', () => {
    const same = NightRange.from({ from: '2027-03-01', to: '2027-03-01' });
    const backwards = NightRange.from({ from: '2027-03-05', to: '2027-03-01' });

    expect(same.isFailure() && same.error.type).toBe('RangeHasNoNight');
    expect(backwards.isFailure() && backwards.error.type).toBe('RangeHasNoNight');
  });

  it('refuses a range of more than 365 nights', () => {
    const range = NightRange.from({ from: '2027-01-01', to: '2028-01-02' });
    expect(range.isFailure() && range.error.type).toBe('RangeTooLong');
  });

  it('refuses a day that is not a real calendar day', () => {
    const impossible = NightRange.from({ from: '2027-02-30', to: '2027-03-02' });
    const malformed = NightRange.from({ from: '2027-03-01', to: 'March 2' });

    expect(impossible.isFailure() && impossible.error.type).toBe('NightDateInvalid');
    expect(malformed.isFailure() && malformed.error.type).toBe('NightDateInvalid');
  });
});
