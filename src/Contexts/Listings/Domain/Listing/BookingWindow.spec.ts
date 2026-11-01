import { BookingWindow } from '@Contexts/Listings/Domain/Listing/BookingWindow';

describe('BookingWindow', () => {
  it('is no notice and a year ahead until a host sets it', () => {
    const none = BookingWindow.defaults();
    expect([none.minNoticeDays, none.maxAdvanceDays]).toEqual([0, 365]);
  });

  it('takes a notice from 0 to 30 days and an advance from 1 to 730, both ends included', () => {
    for (const window of [
      { minNoticeDays: 0, maxAdvanceDays: 1 },
      { minNoticeDays: 30, maxAdvanceDays: 730 },
      { minNoticeDays: 7, maxAdvanceDays: 7 },
    ]) {
      const made = BookingWindow.from(window);
      expect(made.isFailure()).toBe(false);
      expect([made.data!.minNoticeDays, made.data!.maxAdvanceDays]).toEqual([
        window.minNoticeDays,
        window.maxAdvanceDays,
      ]);
    }
  });

  it('refuses a notice out of 0 to 30, an advance out of 1 to 730, or a day count that is not whole', () => {
    for (const bad of [
      { minNoticeDays: -1, maxAdvanceDays: 365 },
      { minNoticeDays: 31, maxAdvanceDays: 365 },
      { minNoticeDays: 1.5, maxAdvanceDays: 365 },
      { minNoticeDays: 0, maxAdvanceDays: 0 },
      { minNoticeDays: 0, maxAdvanceDays: 731 },
      { minNoticeDays: 0, maxAdvanceDays: Number.NaN },
    ]) {
      expect(BookingWindow.from(bad).isFailure()).toBe(true);
    }
  });

  it('refuses a notice longer than the advance', () => {
    expect(BookingWindow.from({ minNoticeDays: 10, maxAdvanceDays: 9 }).isFailure()).toBe(true);
  });
});
