import { costPerBookingOf } from './CostPerBooking';

describe('costPerBookingOf (feature 82)', () => {
  it('is the running costs and the provider fees of the month divided by its bookings, rounded half up to the cent', () => {
    // 50,000 of running costs and 1,234 of fees over 40 bookings: 51,234 / 40 = 1,280.85, so 1,281.
    expect(costPerBookingOf(50000, 1234, 40)).toBe(1281);
    // Exactly half a cent rounds up: 1 / 2 = 0.5, so 1.
    expect(costPerBookingOf(1, 0, 2)).toBe(1);
    // Below half a cent rounds down: 1 / 3 = 0.33, so 0.
    expect(costPerBookingOf(1, 0, 3)).toBe(0);
    // 3 / 2 = 1.5, so 2.
    expect(costPerBookingOf(3, 0, 2)).toBe(2);
  });

  it('is null in a month with no booking, since there is nothing to divide by', () => {
    expect(costPerBookingOf(50000, 1234, 0)).toBeNull();
  });

  it('is 0 when the month cost nothing', () => {
    expect(costPerBookingOf(0, 0, 5)).toBe(0);
  });
});
