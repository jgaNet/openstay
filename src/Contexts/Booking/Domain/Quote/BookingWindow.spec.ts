import { allowsCheckIn, noticeDays } from '@Contexts/Booking/Domain/Quote/BookingWindow';

const AT = '2026-11-01T23:59:59.000Z';

describe('noticeDays', () => {
  it('counts the days from the day of the moment to the check-in, in UTC', () => {
    expect(noticeDays('2026-11-01', AT)).toBe(0);
    expect(noticeDays('2026-11-15', AT)).toBe(14);
    expect(noticeDays('2026-10-31', AT)).toBe(-1);
  });

  it('counts a check-in the next UTC day as one day ahead, whatever the hour', () => {
    expect(noticeDays('2026-11-02', '2026-11-01T00:00:00.000Z')).toBe(1);
    expect(noticeDays('2026-11-02', '2026-11-01T23:59:59.999Z')).toBe(1);
  });

  it('is not a number for a day that does not exist', () => {
    expect(Number.isNaN(noticeDays('2026-02-30', AT))).toBe(true);
  });
});

describe('allowsCheckIn', () => {
  const window = { minNoticeDays: 2, maxAdvanceDays: 30 };

  it('allows a check-in with the notice and the advance the window takes, at both edges', () => {
    expect(allowsCheckIn(window, '2026-11-03', AT)).toBe(true);
    expect(allowsCheckIn(window, '2026-12-01', AT)).toBe(true);
  });

  it('refuses a check-in with less notice, or further ahead', () => {
    expect(allowsCheckIn(window, '2026-11-02', AT)).toBe(false);
    expect(allowsCheckIn(window, '2026-12-02', AT)).toBe(false);
  });

  it('refuses a check-in in the past, whatever the window says', () => {
    expect(allowsCheckIn({ minNoticeDays: 0, maxAdvanceDays: 365 }, '2026-10-31', AT)).toBe(false);
  });
});
