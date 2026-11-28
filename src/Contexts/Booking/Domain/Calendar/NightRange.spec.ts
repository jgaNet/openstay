import { NightRange } from './NightRange';

describe('NightRange', () => {
  it('is the nights from its first day up to the night before its last', () => {
    const range = NightRange.create({ from: '2027-02-27', to: '2027-03-02' }).data as NightRange;

    expect(range.nights()).toEqual(['2027-02-27', '2027-02-28', '2027-03-01']);
  });

  it('takes one night at least and 365 at most', () => {
    expect(NightRange.create({ from: '2027-03-01', to: '2027-03-02' }).isSuccess()).toBe(true);
    // 2028 is a leap year: 1 March 2027 to 29 February 2028 is 365 nights, to 1 March 2028 is 366.
    expect(NightRange.create({ from: '2027-03-01', to: '2028-02-29' }).isSuccess()).toBe(true);
    expect(NightRange.create({ from: '2027-03-01', to: '2028-03-01' }).isFailure()).toBe(true);
    expect(NightRange.create({ from: '2027-03-01', to: '2027-03-01' }).isFailure()).toBe(true);
    expect(NightRange.create({ from: '2027-03-02', to: '2027-03-01' }).isFailure()).toBe(true);
  });

  it('refuses a day that is not a day of the calendar', () => {
    expect(NightRange.create({ from: '2027-02-30', to: '2027-03-01' }).isFailure()).toBe(true);
    expect(NightRange.create({ from: '01/03/2027', to: '2027-03-02' }).isFailure()).toBe(true);
    expect(NightRange.create({ from: undefined, to: '2027-03-02' }).isFailure()).toBe(true);
  });
});
