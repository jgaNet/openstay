import { Discounts } from './Discounts';

describe('Discounts', () => {
  it('is a whole percentage from 0 to 50 for the weekly stay and for the monthly one', () => {
    expect(Discounts.create({ weeklyPercent: 0, monthlyPercent: 50 }).isSuccess()).toBe(true);
    expect(Discounts.create({ weeklyPercent: 51, monthlyPercent: 0 }).isFailure()).toBe(true);
    expect(Discounts.create({ weeklyPercent: 0, monthlyPercent: -1 }).isFailure()).toBe(true);
    expect(Discounts.create({ weeklyPercent: 12.5, monthlyPercent: 0 }).isFailure()).toBe(true);
    expect(Discounts.create({ weeklyPercent: '10', monthlyPercent: 0 }).isFailure()).toBe(true);
  });

  it('is none until a host sets them', () => {
    expect(Discounts.unset().value).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });
  });
});
