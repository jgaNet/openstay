import { Discounts } from '@Contexts/Listings/Domain/Listing/Discounts';

describe('Discounts', () => {
  it('are none until the host sets them', () => {
    expect(Discounts.defaults().details).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });
  });

  it('are whole percentages from 0 to 50, for the weekly and for the monthly stay', () => {
    for (const percent of [0, 1, 50]) {
      expect(Discounts.create({ weeklyPercent: percent, monthlyPercent: percent }).isSuccess()).toBe(true);
    }
  });

  it('are refused outside 0 to 50, and when not whole', () => {
    const refused = [
      { weeklyPercent: 51, monthlyPercent: 0 },
      { weeklyPercent: 0, monthlyPercent: -1 },
      { weeklyPercent: 2.5, monthlyPercent: 0 },
      { weeklyPercent: 0, monthlyPercent: Number.NaN },
    ];
    for (const raw of refused) {
      const result = Discounts.create(raw);
      expect(result.isFailure() && result.error.type).toBe('InvalidDiscount');
    }
  });
});
