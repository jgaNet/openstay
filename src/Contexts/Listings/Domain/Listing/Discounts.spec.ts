import { Discounts } from '@Contexts/Listings/Domain/Listing/Discounts';

describe('Discounts', () => {
  it('are zero until a host sets them', () => {
    const none = Discounts.none();
    expect([none.weeklyPercent, none.monthlyPercent]).toEqual([0, 0]);
  });

  it('are whole percentages from 0 to 50, both ends included', () => {
    for (const percent of [0, 1, 49, 50]) {
      const made = Discounts.from({ weeklyPercent: percent, monthlyPercent: percent });
      expect(made.isFailure()).toBe(false);
      expect(made.data!.weeklyPercent).toBe(percent);
      expect(made.data!.monthlyPercent).toBe(percent);
    }
  });

  it('refuse a percentage out of the range, or one that is not a whole number', () => {
    for (const bad of [-1, 51, 12.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(Discounts.from({ weeklyPercent: bad, monthlyPercent: 0 }).isFailure()).toBe(true);
      expect(Discounts.from({ weeklyPercent: 0, monthlyPercent: bad }).isFailure()).toBe(true);
    }
  });
});
