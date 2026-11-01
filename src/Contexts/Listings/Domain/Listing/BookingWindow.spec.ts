import { BookingWindow } from '@Contexts/Listings/Domain/Listing/BookingWindow';

describe('BookingWindow', () => {
  it('is no notice and a year ahead until the host sets it', () => {
    expect(BookingWindow.defaults().details).toEqual({ minNoticeDays: 0, maxAdvanceDays: 365 });
  });

  it('takes notice from 0 to 30 days and an advance from 1 to 730 days', () => {
    expect(BookingWindow.create({ minNoticeDays: 0, maxAdvanceDays: 1 }).isSuccess()).toBe(true);
    expect(BookingWindow.create({ minNoticeDays: 30, maxAdvanceDays: 730 }).isSuccess()).toBe(true);
  });

  it('refuses a notice outside 0 to 30 days, and when not whole', () => {
    for (const minNoticeDays of [-1, 31, 2.5, Number.NaN]) {
      const result = BookingWindow.create({ minNoticeDays, maxAdvanceDays: 365 });
      expect(result.isFailure() && result.error.type).toBe('InvalidNoticeDays');
    }
  });

  it('refuses an advance outside 1 to 730 days, and when not whole', () => {
    for (const maxAdvanceDays of [0, 731, 90.5]) {
      const result = BookingWindow.create({ minNoticeDays: 0, maxAdvanceDays });
      expect(result.isFailure() && result.error.type).toBe('InvalidAdvanceDays');
    }
  });

  it('refuses a notice longer than the advance', () => {
    const result = BookingWindow.create({ minNoticeDays: 20, maxAdvanceDays: 19 });
    expect(result.isFailure() && result.error.type).toBe('NoticeAboveAdvance');
  });
});
