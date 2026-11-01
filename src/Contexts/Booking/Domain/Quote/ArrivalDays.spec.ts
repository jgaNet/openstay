import { checkInAllowed, checkOutAllowed, weekdayOf } from '@Contexts/Booking/Domain/Quote/ArrivalDays';

describe('ArrivalDays', () => {
  it('names the weekday of a day in UTC', () => {
    expect(weekdayOf('2026-11-15')).toBe('sunday');
    expect(weekdayOf('2026-11-21')).toBe('saturday');
    expect(weekdayOf('2026-11-16')).toBe('monday');
  });

  it('names no weekday for a text that is no day', () => {
    expect(weekdayOf('2026-02-30')).toBeUndefined();
    expect(weekdayOf('not a day')).toBeUndefined();
  });

  it('allows a check-in on a day the listing takes for check-ins, and no other', () => {
    const terms = { checkInDays: ['saturday'], checkOutDays: ['sunday'] };
    expect(checkInAllowed(terms, '2026-11-21')).toBe(true);
    expect(checkInAllowed(terms, '2026-11-22')).toBe(false);
  });

  it('allows a check-out on a day the listing takes for check-outs, and no other', () => {
    const terms = { checkInDays: ['saturday'], checkOutDays: ['sunday'] };
    expect(checkOutAllowed(terms, '2026-11-22')).toBe(true);
    expect(checkOutAllowed(terms, '2026-11-21')).toBe(false);
  });

  it('refuses a text that is no day', () => {
    const terms = { checkInDays: ['saturday'], checkOutDays: ['saturday'] };
    expect(checkInAllowed(terms, 'not a day')).toBe(false);
    expect(checkOutAllowed(terms, 'not a day')).toBe(false);
  });
});
