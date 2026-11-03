import { stayDiscountLine } from './StayDiscount';

const both = { weeklyPercent: 10, monthlyPercent: 20 };
/** A stay that starts today, so that it is inside any last-minute window. */
const today = 0;

const discount = (
  nights: number,
  nightsAmount: number,
  discounts: typeof both,
  lastMinute: { withinDays: number; percent: number } | null = null,
  daysToCheckIn = 30,
) => stayDiscountLine({ nights, daysToCheckIn, nightsAmount, discounts, lastMinute });

describe('stayDiscountLine', () => {
  it('gives no discount to a stay shorter than 7 nights', () => {
    expect(discount(6, 60000, both)).toBeNull();
    expect(discount(1, 10000, both)).toBeNull();
  });

  it('gives the weekly discount from 7 nights, and the monthly one from 28 nights instead of it', () => {
    expect(discount(7, 70000, both)).toEqual({ label: 'Weekly discount', for: 'host', amount: -7000 });
    expect(discount(27, 270000, both)).toEqual({ label: 'Weekly discount', for: 'host', amount: -27000 });
    expect(discount(28, 280000, both)).toEqual({ label: 'Monthly discount', for: 'host', amount: -56000 });
  });

  it('gives no discount for a 28-night stay whose monthly discount is 0, not the weekly one', () => {
    expect(discount(28, 280000, { weeklyPercent: 10, monthlyPercent: 0 })).toBeNull();
  });

  it('gives no discount when the percentage that applies is 0', () => {
    expect(discount(7, 70000, { weeklyPercent: 0, monthlyPercent: 20 })).toBeNull();
  });

  it('rounds the amount down to the cent before it is made negative: 10 % of 70 007 cents is −7 000', () => {
    expect(discount(7, 70007, { weeklyPercent: 10, monthlyPercent: 0 })).toEqual({
      label: 'Weekly discount',
      for: 'host',
      amount: -7000,
    });
  });

  it('gives the last-minute discount to a stay that starts within its days, whatever its length', () => {
    expect(discount(2, 20000, both, { withinDays: 3, percent: 15 }, 3)).toEqual({
      label: 'Last-minute discount',
      for: 'host',
      amount: -3000,
    });
    expect(discount(2, 20000, both, { withinDays: 3, percent: 15 }, today)).toEqual({
      label: 'Last-minute discount',
      for: 'host',
      amount: -3000,
    });
  });

  it('gives no last-minute discount to a stay that starts later than its days, or before today', () => {
    expect(discount(2, 20000, both, { withinDays: 3, percent: 15 }, 4)).toBeNull();
    expect(discount(2, 20000, both, { withinDays: 3, percent: 15 }, -1)).toBeNull();
  });

  it('gives the larger of the stay discount and the last-minute one, as one line only', () => {
    expect(discount(7, 70000, both, { withinDays: 3, percent: 15 }, 2)).toEqual({
      label: 'Last-minute discount',
      for: 'host',
      amount: -10500,
    });
    expect(discount(7, 70000, both, { withinDays: 3, percent: 5 }, 2)).toEqual({
      label: 'Weekly discount',
      for: 'host',
      amount: -7000,
    });
  });

  it('keeps the stay discount on a tie, so that a tie never changes the line a stay had', () => {
    expect(discount(7, 70000, both, { withinDays: 3, percent: 10 }, 2)).toEqual({
      label: 'Weekly discount',
      for: 'host',
      amount: -7000,
    });
  });

  it('takes the last-minute discount for a 28-night stay whose monthly discount is 0', () => {
    expect(discount(28, 280000, { weeklyPercent: 10, monthlyPercent: 0 }, { withinDays: 3, percent: 12 }, 1)).toEqual({
      label: 'Last-minute discount',
      for: 'host',
      amount: -33600,
    });
  });

  it('gives no line when the larger percentage is 0', () => {
    expect(discount(2, 20000, both, { withinDays: 3, percent: 0 }, 1)).toBeNull();
  });
});
