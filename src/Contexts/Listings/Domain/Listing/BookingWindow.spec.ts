import { BookingWindow } from './BookingWindow';
import { InvalidAdvanceDays, InvalidNoticeDays, NoticeLongerThanAdvance } from './ListingExceptions';

describe('BookingWindow', () => {
  it('is no notice and a year ahead until the host sets it', () => {
    expect(BookingWindow.unset().value).toEqual({ minNoticeDays: 0, maxAdvanceDays: 365 });
  });

  it('takes a whole number of notice from 0 to 30 and of days ahead from 1 to 730, the ends included', () => {
    expect(BookingWindow.create({ minNoticeDays: 0, maxAdvanceDays: 1 }).data).toEqual(
      new BookingWindow({ minNoticeDays: 0, maxAdvanceDays: 1 }),
    );
    expect(BookingWindow.create({ minNoticeDays: 30, maxAdvanceDays: 730 }).isFailure()).toBe(false);
  });

  it('refuses a notice outside 0 to 30, an advance outside 1 to 730, a fraction, and a notice longer than the advance', () => {
    expect(BookingWindow.create({ minNoticeDays: 31, maxAdvanceDays: 365 }).error).toBeInstanceOf(InvalidNoticeDays);
    expect(BookingWindow.create({ minNoticeDays: -1, maxAdvanceDays: 365 }).error).toBeInstanceOf(InvalidNoticeDays);
    expect(BookingWindow.create({ minNoticeDays: 1.5, maxAdvanceDays: 365 }).error).toBeInstanceOf(InvalidNoticeDays);
    expect(BookingWindow.create({ minNoticeDays: 0, maxAdvanceDays: 0 }).error).toBeInstanceOf(InvalidAdvanceDays);
    expect(BookingWindow.create({ minNoticeDays: 0, maxAdvanceDays: 731 }).error).toBeInstanceOf(InvalidAdvanceDays);
    expect(BookingWindow.create({ minNoticeDays: 10, maxAdvanceDays: 9 }).error).toBeInstanceOf(
      NoticeLongerThanAdvance,
    );
  });
});
