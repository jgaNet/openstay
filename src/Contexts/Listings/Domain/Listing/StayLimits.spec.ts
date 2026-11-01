import { StayLimits } from '@Contexts/Listings/Domain/Listing/StayLimits';

describe('StayLimits', () => {
  it('takes any stay from 1 to 365 nights by default', () => {
    expect(StayLimits.defaults().details).toEqual({ minNights: 1, maxNights: 365 });
  });

  it('accepts limits in range, with the shortest equal to the longest', () => {
    expect(StayLimits.create({ minNights: 2, maxNights: 14 }).data?.details).toEqual({ minNights: 2, maxNights: 14 });
    expect(StayLimits.create({ minNights: 7, maxNights: 7 }).isSuccess()).toBe(true);
  });

  it.each([
    [{ minNights: 0, maxNights: 10 }, 'InvalidMinNights'],
    [{ minNights: 1.5, maxNights: 10 }, 'InvalidMinNights'],
    [{ minNights: 1, maxNights: 366 }, 'InvalidMaxNights'],
    [{ minNights: 5, maxNights: 3 }, 'MinNightsAboveMax'],
  ])('refuses %j', (raw, type) => {
    const limits = StayLimits.create(raw);
    expect(limits.isFailure()).toBe(true);
    expect(limits.error?.type).toBe(type);
  });
});
