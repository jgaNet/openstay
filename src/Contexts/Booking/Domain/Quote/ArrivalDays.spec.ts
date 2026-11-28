import { staysOnArrivalDays } from './ArrivalDays';
import { CheckInDayNotAllowed, CheckOutDayNotAllowed } from './QuoteExceptions';

const every = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const saturdays = { checkInDays: ['saturday'], checkOutDays: ['saturday'] };

// 2027-03-01 is a Monday, so 2027-03-06 is a Saturday and 2027-03-08 a Monday.
describe('staysOnArrivalDays', () => {
  it('takes every stay while the listing allows every day', () => {
    expect(
      staysOnArrivalDays({ checkInDays: every, checkOutDays: every }, '2027-03-02', '2027-03-05').isFailure(),
    ).toBe(false);
  });

  it('takes a stay that starts and ends on the days the listing allows, judged by the date in UTC', () => {
    expect(staysOnArrivalDays(saturdays, '2027-03-06', '2027-03-13').isFailure()).toBe(false);
  });

  it('refuses a check-in on a day the listing does not allow', () => {
    const refused = staysOnArrivalDays(saturdays, '2027-03-08', '2027-03-13');
    expect(refused.isFailure()).toBe(true);
    expect(refused.error).toBeInstanceOf(CheckInDayNotAllowed);
  });

  it('refuses a check-out on a day the listing does not allow', () => {
    const refused = staysOnArrivalDays(saturdays, '2027-03-06', '2027-03-08');
    expect(refused.isFailure()).toBe(true);
    expect(refused.error).toBeInstanceOf(CheckOutDayNotAllowed);
  });

  it('judges the check-in and the check-out by their own lists', () => {
    const mondayIn = { checkInDays: ['monday'], checkOutDays: ['saturday'] };
    expect(staysOnArrivalDays(mondayIn, '2027-03-01', '2027-03-06').isFailure()).toBe(false);
    expect(staysOnArrivalDays(mondayIn, '2027-03-06', '2027-03-13').error).toBeInstanceOf(CheckInDayNotAllowed);
  });
});
