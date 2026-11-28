import { StayLimits } from './StayLimits';

describe('StayLimits', () => {
  it('are 1 and 365 until the host sets them', () => {
    expect(StayLimits.unset().value).toEqual({ minNights: 1, maxNights: 365 });
  });

  it('take whole numbers of nights from 1 to 365, the shortest not above the longest', () => {
    expect(StayLimits.create({ minNights: 2, maxNights: 5 }).isSuccess()).toBe(true);
    expect(StayLimits.create({ minNights: 3, maxNights: 3 }).isSuccess()).toBe(true);
    expect(StayLimits.create({ minNights: 0, maxNights: 5 }).isFailure()).toBe(true);
    expect(StayLimits.create({ minNights: 1, maxNights: 366 }).isFailure()).toBe(true);
    expect(StayLimits.create({ minNights: 1.5, maxNights: 5 }).isFailure()).toBe(true);
    expect(StayLimits.create({ minNights: 6, maxNights: 5 }).isFailure()).toBe(true);
  });
});
