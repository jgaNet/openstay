import { stayDiscountLine } from './StayDiscount';

const both = { weeklyPercent: 10, monthlyPercent: 20 };

describe('stayDiscountLine', () => {
  it('gives no discount to a stay shorter than 7 nights', () => {
    expect(stayDiscountLine(6, 60000, both)).toBeNull();
    expect(stayDiscountLine(1, 10000, both)).toBeNull();
  });

  it('gives the weekly discount from 7 nights, and the monthly one from 28 nights instead of it', () => {
    expect(stayDiscountLine(7, 70000, both)).toEqual({ label: 'Weekly discount', for: 'host', amount: -7000 });
    expect(stayDiscountLine(27, 270000, both)).toEqual({ label: 'Weekly discount', for: 'host', amount: -27000 });
    expect(stayDiscountLine(28, 280000, both)).toEqual({ label: 'Monthly discount', for: 'host', amount: -56000 });
  });

  it('gives no discount for a 28-night stay whose monthly discount is 0, not the weekly one', () => {
    expect(stayDiscountLine(28, 280000, { weeklyPercent: 10, monthlyPercent: 0 })).toBeNull();
  });

  it('gives no discount when the percentage that applies is 0', () => {
    expect(stayDiscountLine(7, 70000, { weeklyPercent: 0, monthlyPercent: 20 })).toBeNull();
  });

  it('rounds the amount down to the cent before it is made negative: 10 % of 70 007 cents is −7 000', () => {
    expect(stayDiscountLine(7, 70007, { weeklyPercent: 10, monthlyPercent: 0 })).toEqual({
      label: 'Weekly discount',
      for: 'host',
      amount: -7000,
    });
  });
});
