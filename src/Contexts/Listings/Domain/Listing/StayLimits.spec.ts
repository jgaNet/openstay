import { StayLimits } from '@Contexts/Listings/Domain/Listing/StayLimits';

describe('StayLimits', () => {
  it('is 1 to 365 nights until a host sets its own', () => {
    expect(StayLimits.defaults().minNights).toBe(1);
    expect(StayLimits.defaults().maxNights).toBe(365);
  });

  it('takes whole nights from 1 to 365, with the shortest not above the longest', () => {
    const limits = StayLimits.from({ minNights: 2, maxNights: 2 });
    expect(limits.isSuccess() && [limits.data.minNights, limits.data.maxNights]).toEqual([2, 2]);
  });

  it('refuses a night count outside 1 to 365, or not whole, naming the rule', () => {
    expect(StayLimits.from({ minNights: 0, maxNights: 10 }).isFailure()).toBe(true);
    expect(StayLimits.from({ minNights: 1, maxNights: 366 }).isFailure()).toBe(true);
    const fraction = StayLimits.from({ minNights: 1.5, maxNights: 10 });
    expect(fraction.isFailure() && fraction.error.type).toBe('StayLimitsOutOfRange');
  });

  it('refuses a shortest stay above the longest, naming the rule', () => {
    const inverted = StayLimits.from({ minNights: 5, maxNights: 3 });
    expect(inverted.isFailure() && inverted.error.type).toBe('StayLimitsInverted');
  });
});
