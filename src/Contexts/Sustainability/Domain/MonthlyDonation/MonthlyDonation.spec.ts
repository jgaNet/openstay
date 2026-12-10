import { Donation } from '@Contexts/Sustainability/Domain/Donation/Donation';
import { DonationReceivedEvent } from '@Contexts/Sustainability/Domain/Donation/Events/DonationEvents';

import { MonthlyDonation } from './MonthlyDonation';
import {
  MonthlyDonationAbandonedEvent,
  MonthlyDonationActivatedEvent,
  MonthlyDonationAmountChangedEvent,
  MonthlyDonationLapsedEvent,
  MonthlyDonationPledgedEvent,
  MonthlyDonationStoppedEvent,
} from './MonthlyDonationEvents';

const at = new Date('2026-12-10T10:00:00.000Z');
const later = new Date('2027-01-10T10:00:00.000Z');

function pledged(input: Partial<{ amount: number; public: boolean; name: string | null }> = {}) {
  const made = MonthlyDonation.pledgeMonthly({
    accountId: 'donor',
    amount: 1000,
    public: false,
    name: null,
    at,
    ...input,
  });
  if (made.isFailure()) throw made.error;
  made.data.pullDomainEvents();
  return made.data;
}

function active() {
  const monthly = pledged();
  monthly.receiveMonth({ chargeId: 'in_1', at });
  monthly.pullDomainEvents();
  return monthly;
}

const refusal = (result: { isFailure(): boolean; error?: unknown }) =>
  (result as { error: { type: string } }).error.type;

describe('MonthlyDonation', () => {
  it('is pledged pending, with its id born here, and records that it was pledged', () => {
    const made = MonthlyDonation.pledgeMonthly({ accountId: 'donor', amount: 1000, public: false, name: null, at });
    if (made.isFailure()) throw made.error;
    const monthly = made.data;

    expect(monthly.toSnapshot()).toMatchObject({
      accountId: 'donor',
      amount: 1000,
      public: false,
      name: null,
      status: 'pending',
      charges: [],
      endedAt: null,
      version: 0,
    });
    const events = monthly.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(MonthlyDonationPledgedEvent);
    expect(events[0].payload).toEqual({
      monthlyDonationId: monthly.toSnapshot().id,
      accountId: 'donor',
      amount: 1000,
      at: '2026-12-10T10:00:00.000Z',
    });
  });

  it('refuses an amount below 100 cents or not whole, and a public pledge without a name, as a donation does', () => {
    const base = { accountId: 'donor', public: false, name: null, at };
    expect(refusal(MonthlyDonation.pledgeMonthly({ ...base, amount: 99 }))).toBe('InvalidDonationAmount');
    expect(refusal(MonthlyDonation.pledgeMonthly({ ...base, amount: 150.5 }))).toBe('InvalidDonationAmount');
    expect(refusal(MonthlyDonation.pledgeMonthly({ ...base, amount: 500, public: true, name: '  ' }))).toBe(
      'InvalidDonationName',
    );
  });

  it('keeps no name when it is not public', () => {
    expect(pledged({ name: 'Ada' }).name).toBeNull();
    expect(pledged({ public: true, name: 'Ada' }).name).toBe('Ada');
  });

  it('becomes active with its first month, and counts a charge once', () => {
    const monthly = pledged();

    expect(monthly.receiveMonth({ chargeId: 'in_1', at })).toBe(true);
    expect(monthly.toSnapshot().status).toBe('active');
    const events = monthly.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(MonthlyDonationActivatedEvent);

    expect(monthly.receiveMonth({ chargeId: 'in_1', at })).toBe(false);
    expect(monthly.receiveMonth({ chargeId: 'in_2', at: later })).toBe(true);
    expect(monthly.pullDomainEvents()).toHaveLength(0);
    expect(monthly.toSnapshot().charges).toEqual(['in_1', 'in_2']);
  });

  it('is stopped by its donor alone, once, and records that it was stopped', () => {
    const monthly = active();

    expect(refusal(monthly.stop({ by: 'someone-else', at }))).toBe('MonthlyDonationNotYours');
    expect(monthly.stop({ by: 'donor', at: later }).isSuccess()).toBe(true);
    expect(monthly.toSnapshot()).toMatchObject({ status: 'stopped', endedAt: '2027-01-10T10:00:00.000Z' });
    expect(monthly.pullDomainEvents()[0]).toBeInstanceOf(MonthlyDonationStoppedEvent);

    expect(refusal(monthly.stop({ by: 'donor', at: later }))).toBe('MonthlyDonationEnded');
  });

  it('may be stopped before its first month is paid', () => {
    const monthly = pledged();
    expect(monthly.stop({ by: 'donor', at }).isSuccess()).toBe(true);
    expect(monthly.toSnapshot().status).toBe('stopped');
  });

  it('changes its amount from the next month on, only by its donor and only while it runs', () => {
    expect(refusal(pledged().changeAmount({ by: 'donor', amount: 2000, at }))).toBe('MonthlyDonationNotActive');

    const monthly = active();
    expect(refusal(monthly.changeAmount({ by: 'someone-else', amount: 2000, at }))).toBe('MonthlyDonationNotYours');
    expect(refusal(monthly.changeAmount({ by: 'donor', amount: 50, at }))).toBe('InvalidDonationAmount');

    expect(monthly.changeAmount({ by: 'donor', amount: 2000, at }).isSuccess()).toBe(true);
    expect(monthly.toSnapshot().amount).toBe(2000);
    const events = monthly.pullDomainEvents();
    expect(events[0]).toBeInstanceOf(MonthlyDonationAmountChangedEvent);
    expect(events[0].payload).toMatchObject({ amount: 2000 });

    expect(monthly.changeAmount({ by: 'donor', amount: 2000, at }).isSuccess()).toBe(true);
    expect(monthly.pullDomainEvents()).toHaveLength(0);

    monthly.stop({ by: 'donor', at });
    expect(refusal(monthly.changeAmount({ by: 'donor', amount: 3000, at }))).toBe('MonthlyDonationEnded');
  });

  it('lapses when the provider gives up, with its amount for the notice; a stopped one does not', () => {
    const monthly = active();
    monthly.lapse({ at: later });
    expect(monthly.toSnapshot()).toMatchObject({ status: 'lapsed', endedAt: '2027-01-10T10:00:00.000Z' });
    const events = monthly.pullDomainEvents();
    expect(events[0]).toBeInstanceOf(MonthlyDonationLapsedEvent);
    expect(events[0].payload).toMatchObject({ accountId: 'donor', amount: 1000 });

    const stopped = active();
    stopped.stop({ by: 'donor', at });
    stopped.pullDomainEvents();
    stopped.lapse({ at: later });
    expect(stopped.toSnapshot().status).toBe('stopped');
    expect(stopped.pullDomainEvents()).toHaveLength(0);
  });

  it('is abandoned, not lapsed, when the provider gives up before a first month is paid, and is then ended', () => {
    const monthly = pledged();
    monthly.lapse({ at: later });

    expect(monthly.toSnapshot()).toMatchObject({ status: 'abandoned', endedAt: '2027-01-10T10:00:00.000Z' });
    const events = monthly.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(MonthlyDonationAbandonedEvent);
    expect(refusal(monthly.stop({ by: 'donor', at }))).toBe('MonthlyDonationEnded');
    expect(refusal(monthly.changeAmount({ by: 'donor', amount: 2000, at }))).toBe('MonthlyDonationEnded');
  });

  it('counts a month taken after a stop as money given, and stays stopped', () => {
    const monthly = active();
    monthly.stop({ by: 'donor', at });
    expect(monthly.receiveMonth({ chargeId: 'in_2', at: later })).toBe(true);
    expect(monthly.toSnapshot().status).toBe('stopped');
  });

  it('is rebuilt from storage without recording anything, and refuses corrupted data', () => {
    const snapshot = active().toSnapshot();
    const rebuilt = MonthlyDonation.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toHaveLength(0);
    expect(() => MonthlyDonation.fromSnapshot({ ...snapshot, status: 'unknown' as never })).toThrow();
  });
});

describe('Donation received from a monthly donation', () => {
  it('is paid at once, names the monthly donation, carries its public choice, and opens no payment', () => {
    const made = Donation.receive({
      accountId: 'donor',
      monthlyDonationId: 'monthly-1',
      amount: 1000,
      fee: 40,
      public: true,
      name: 'Ada',
      at,
    });
    if (made.isFailure()) throw made.error;

    expect(made.data.toSnapshot()).toMatchObject({
      status: 'paid',
      fee: 40,
      paidAt: '2026-12-10T10:00:00.000Z',
      monthlyDonationId: 'monthly-1',
      bookingId: null,
      public: true,
      name: 'Ada',
    });
    const events = made.data.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(DonationReceivedEvent);
  });
});
