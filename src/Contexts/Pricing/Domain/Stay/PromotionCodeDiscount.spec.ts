import { stayDiscount, stayDiscountLine } from './StayDiscount';
import { stayPricing } from './StayPriceLines';

const base = {
  nights: 3,
  daysToCheckIn: 30,
  nightsAmount: 30000,
  discounts: { weeklyPercent: 10, monthlyPercent: 0 },
  lastMinute: null,
};

describe('A promotion code as a candidate for the largest discount (ADR 47)', () => {
  it('gives its discount as one named line when it is larger than the others', () => {
    const choice = stayDiscount({ ...base, promotionCode: { percent: 20 } });
    expect(choice).toEqual({ line: { label: 'Promotion code', for: 'host', amount: -6000 }, viaCode: true });
  });

  it('is not applied when a larger discount the stay could take is there, or when it ties one', () => {
    const week = { ...base, nights: 7, nightsAmount: 70000 };
    const smaller = stayDiscount({ ...week, promotionCode: { percent: 5 } });
    expect(smaller).toEqual({ line: { label: 'Weekly discount', for: 'host', amount: -7000 }, viaCode: false });

    const tied = stayDiscount({ ...week, promotionCode: { percent: 10 } });
    expect(tied.viaCode).toBe(false);
    expect(tied.line?.label).toBe('Weekly discount');
  });

  it('is the only discount of a stay shorter than the weekly one', () => {
    const choice = stayDiscount({ ...base, nights: 2, nightsAmount: 20000, promotionCode: { percent: 15 } });
    expect(choice).toEqual({ line: { label: 'Promotion code', for: 'host', amount: -3000 }, viaCode: true });
  });

  it('is compared with the last-minute discount as with the others, and never changes a stay without one', () => {
    const lastMinute = { withinDays: 3, percent: 15 };
    const beaten = stayDiscount({
      ...base,
      daysToCheckIn: 1,
      lastMinute,
      promotionCode: { percent: 12 },
    });
    expect(beaten.line?.label).toBe('Last-minute discount');
    expect(beaten.viaCode).toBe(false);

    const none = stayDiscountLine({ ...base, nights: 2, promotionCode: null });
    expect(none).toBeNull();
  });

  it('is reported by the stay lines, so that a quote keeps the code only when its discount applies', () => {
    const applied = stayPricing({
      nights: 3,
      guests: 2,
      daysToCheckIn: 30,
      nightsAmount: 30000,
      discounts: { weeklyPercent: 0, monthlyPercent: 0 },
      lastMinute: null,
      extraGuests: null,
      promotionCode: { percent: 10 },
    });
    expect(applied.promotionCodeApplied).toBe(true);
    expect(applied.lines.map(line => line.label)).toEqual(['Nights', 'Promotion code']);

    const notApplied = stayPricing({
      nights: 7,
      guests: 2,
      daysToCheckIn: 30,
      nightsAmount: 70000,
      discounts: { weeklyPercent: 20, monthlyPercent: 0 },
      lastMinute: null,
      extraGuests: null,
      promotionCode: { percent: 10 },
    });
    expect(notApplied.promotionCodeApplied).toBe(false);
  });
});
