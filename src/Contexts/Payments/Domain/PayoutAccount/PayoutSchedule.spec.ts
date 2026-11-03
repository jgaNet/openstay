import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';
import { PayoutScheduleSetEvent } from '@Contexts/Payments/Domain/PayoutAccount/Events/PayoutAccountEvents';
import {
  UnknownPayoutSchedule,
  UnknownWeekday,
  WeekdayRequired,
} from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import { PayoutSchedule, weekdayOf } from '@Contexts/Payments/Domain/PayoutAccount/PayoutSchedule';

const opened = () =>
  PayoutAccount.open({
    hostId: 'ines',
    providerAccountId: 'acct_1',
    onboardingUrl: 'https://provider.test/onboard/acct_1',
    status: 'pending',
  }).data as PayoutAccount;

describe('PayoutAccount schedule (feature 47)', () => {
  it('is paid per booking by default, with no weekday', () => {
    const account = opened();

    expect(account).toMatchObject({ schedule: PayoutSchedule.DAILY, weekday: null });
    expect(account.pullDomainEvents().filter(event => event instanceof PayoutScheduleSetEvent)).toHaveLength(0);
  });

  it('is weekly on the weekday chosen, and records that it was set', () => {
    const account = opened();

    expect(account.setSchedule({ schedule: 'weekly', weekday: 'monday' }).isSuccess()).toBe(true);
    expect(account).toMatchObject({ schedule: 'weekly', weekday: 'monday' });
    const events = account.pullDomainEvents().filter(event => event instanceof PayoutScheduleSetEvent);
    expect(events).toHaveLength(1);
    expect(events[0].payload).toEqual({ hostId: 'ines', schedule: 'weekly', weekday: 'monday' });
  });

  it('refuses a weekly schedule without a weekday, and a weekday or a schedule it does not know', () => {
    const account = opened();

    const missing = account.setSchedule({ schedule: 'weekly' });
    expect(missing.isFailure() && missing.error).toBeInstanceOf(WeekdayRequired);
    const unknownDay = account.setSchedule({ schedule: 'weekly', weekday: 'funday' });
    expect(unknownDay.isFailure() && unknownDay.error).toBeInstanceOf(UnknownWeekday);
    const unknown = account.setSchedule({ schedule: 'fortnightly', weekday: 'monday' });
    expect(unknown.isFailure() && unknown.error).toBeInstanceOf(UnknownPayoutSchedule);

    expect(account).toMatchObject({ schedule: 'daily', weekday: null });
    expect(account.pullDomainEvents()).toHaveLength(1);
  });

  it('keeps no weekday for a daily schedule, and the same choice again changes nothing', () => {
    const account = opened();
    account.setSchedule({ schedule: 'weekly', weekday: 'friday' });
    account.pullDomainEvents();

    expect(account.setSchedule({ schedule: 'daily', weekday: 'friday' }).isSuccess()).toBe(true);
    expect(account).toMatchObject({ schedule: 'daily', weekday: null });
    expect(account.setSchedule({ schedule: 'daily' }).isSuccess()).toBe(true);
    expect(account.pullDomainEvents().filter(event => event instanceof PayoutScheduleSetEvent)).toHaveLength(1);
  });

  it('is rebuilt from storage with its schedule, recording nothing', () => {
    const account = opened();
    account.setSchedule({ schedule: 'weekly', weekday: 'sunday' });
    const rebuilt = PayoutAccount.fromSnapshot({ ...account.toSnapshot(), version: 1 });

    expect(rebuilt).toMatchObject({ schedule: 'weekly', weekday: 'sunday' });
    expect(rebuilt.pullDomainEvents()).toHaveLength(0);
  });
});

describe('weekdayOf', () => {
  it('names the weekday of a moment in UTC, Monday first', () => {
    expect(weekdayOf(new Date('2026-11-02T23:30:00.000Z'))).toBe('monday');
    expect(weekdayOf(new Date('2026-11-08T00:00:00.000Z'))).toBe('sunday');
  });
});
