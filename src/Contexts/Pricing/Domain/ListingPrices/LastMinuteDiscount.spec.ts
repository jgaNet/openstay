import { LastMinuteDiscount } from './LastMinuteDiscount';

describe('LastMinuteDiscount', () => {
  it('is a whole number of days from 1 to 30, and a whole percentage from 0 to 50', () => {
    expect(LastMinuteDiscount.create({ withinDays: 1, percent: 0 }).isSuccess()).toBe(true);
    expect(LastMinuteDiscount.create({ withinDays: 30, percent: 50 }).isSuccess()).toBe(true);
    expect(LastMinuteDiscount.create({ withinDays: 0, percent: 10 }).isFailure()).toBe(true);
    expect(LastMinuteDiscount.create({ withinDays: 31, percent: 10 }).isFailure()).toBe(true);
    expect(LastMinuteDiscount.create({ withinDays: 2.5, percent: 10 }).isFailure()).toBe(true);
    expect(LastMinuteDiscount.create({ withinDays: 2, percent: 51 }).isFailure()).toBe(true);
    expect(LastMinuteDiscount.create({ withinDays: 2, percent: -1 }).isFailure()).toBe(true);
    expect(LastMinuteDiscount.create({ withinDays: '2', percent: 10 }).isFailure()).toBe(true);
  });

  it('names the refusal: the days, or the percentage, whichever is out of range', () => {
    const days = LastMinuteDiscount.create({ withinDays: 31, percent: 10 });
    expect(days.isFailure() && days.error.type).toBe('InvalidLastMinuteDays');
    const percent = LastMinuteDiscount.create({ withinDays: 2, percent: 51 });
    expect(percent.isFailure() && percent.error.type).toBe('InvalidLastMinutePercent');
  });
});
