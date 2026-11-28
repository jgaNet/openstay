import { stayWithinWindow } from './BookingWindow';
import { NoticeTooShort, StartsTooFarAhead } from './QuoteExceptions';

const window = { minNoticeDays: 2, maxAdvanceDays: 30 };
const today = new Date('2027-03-01T23:59:00Z');

describe('stayWithinWindow', () => {
  it('takes a stay that starts within the notice and the advance, counted in whole UTC days from today', () => {
    expect(stayWithinWindow(window, '2027-03-03', today).isFailure()).toBe(false);
    expect(stayWithinWindow(window, '2027-03-31', today).isFailure()).toBe(false);
  });

  it('refuses a stay that starts with less notice than the listing takes, the day of the check-in included', () => {
    const tooSoon = stayWithinWindow(window, '2027-03-02', today);
    expect(tooSoon.isFailure()).toBe(true);
    expect(tooSoon.error).toBeInstanceOf(NoticeTooShort);
    expect(stayWithinWindow({ minNoticeDays: 0, maxAdvanceDays: 30 }, '2027-03-01', today).isFailure()).toBe(false);
  });

  it('refuses a stay that starts further ahead than the listing takes', () => {
    const tooFar = stayWithinWindow(window, '2027-04-01', today);
    expect(tooFar.isFailure()).toBe(true);
    expect(tooFar.error).toBeInstanceOf(StartsTooFarAhead);
  });

  it('counts the days from the UTC day of the moment, not the local one', () => {
    const lateEvening = new Date('2027-03-01T23:30:00Z');
    expect(stayWithinWindow({ minNoticeDays: 1, maxAdvanceDays: 30 }, '2027-03-02', lateEvening).isFailure()).toBe(
      false,
    );
  });
});
