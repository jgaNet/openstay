import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';

import { AskPayoutsSweep } from '@Contexts/Payments/Application/Sweeps/AskPayoutsSweep';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { Payout, PayoutStatus } from '@Contexts/Payments/Domain/Payout/Payout';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';
import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

const MONDAY = new Date('2026-11-02T10:00:00Z');
const TUESDAY = new Date('2026-11-03T10:00:00Z');

const payment = (bookingId: string, amount: number, held = false) =>
  ({
    bookingId,
    payoutFor: () => (held ? undefined : { bookingId, hostId: 'host-1', amount }),
    payoutHeld: () => held,
  }) as unknown as Payment;

function setup(payments: Payment[]) {
  const stored: Payout[] = [];
  const live = (payout: Payout) => payout.status !== PayoutStatus.FAILED;
  const payouts = {
    findLiveByBooking: async (id: string) =>
      stored.find(payout => live(payout) && payout.bookings.some(line => line.bookingId === id)),
    findLiveByReference: async (reference: string) =>
      stored.find(payout => live(payout) && payout.reference === reference),
    countFailedByBooking: async () => 0,
    findOwed: async () => stored.filter(payout => payout.status === PayoutStatus.OWED),
    save: async (payout: Payout) => {
      if (!stored.includes(payout)) stored.push(payout);
      return Result.ok();
    },
  } as unknown as IPayoutRepository;
  const account = PayoutAccount.open({ hostId: 'host-1', providerAccountId: 'acct_1', onboardingUrl: 'u' });
  account.providerSays('enabled', 1);
  const accounts = { findByHost: async () => account } as unknown as IPayoutAccountRepository;
  const repository = {
    findPaidCheckedInBy: async () =>
      payments.filter(p => !stored.some(s => live(s) && s.bookings.some(l => l.bookingId === p.bookingId))),
    findByBooking: async (id: string) => payments.find(p => p.bookingId === id),
  } as unknown as IPaymentRepository;
  const asked: Array<{ amount: number; reference: string; idempotencyKey: string }> = [];
  const provider = {
    payOut: async (args: { amount: number; reference: string; idempotencyKey: string }) => {
      asked.push(args);
      return Result.ok({ providerPayoutId: `po_${asked.length}` });
    },
  } as unknown as IPaymentProvider;
  const context = {
    withTransaction: (work: () => Promise<unknown>) => work(),
    afterCommit: () => undefined,
  } as unknown as ExecutionContext;
  return { sweep: new AskPayoutsSweep(repository, payouts, accounts, provider), account, asked, stored, context };
}

describe('AskPayoutsSweep', () => {
  it('pays a daily host one payout per booking, referenced by the booking', async () => {
    const { sweep, asked, context } = setup([payment('b1', 100), payment('b2', 200)]);
    await sweep.run(context, TUESDAY);
    expect(asked.map(a => [a.reference, a.amount, a.idempotencyKey])).toEqual([
      ['b1', 100, 'payout:b1:0'],
      ['b2', 200, 'payout:b2:0'],
    ]);
  });

  it('pays a weekly host everything due in one payout, on their weekday only', async () => {
    const { sweep, account, asked, stored, context } = setup([payment('b1', 100), payment('b2', 200)]);
    account.setSchedule({ schedule: 'weekly', weekday: 'monday' });

    expect(await sweep.run(context, TUESDAY)).toBe(0);
    expect(asked).toEqual([]);

    expect(await sweep.run(context, MONDAY)).toBe(1);
    expect(asked).toEqual([
      {
        account: 'acct_1',
        amount: 300,
        reference: stored[0].id.value,
        idempotencyKey: `payout:${stored[0].id.value}:0`,
      },
    ]);
    expect(stored[0].bookings.map(line => line.bookingId)).toEqual(['b1', 'b2']);

    expect(await sweep.run(context, MONDAY)).toBe(0);
    expect(asked).toHaveLength(1);
  });

  it('keeps the booking id as the reference of a weekly payout of one booking', async () => {
    const { sweep, account, asked, context } = setup([payment('b1', 100)]);
    account.setSchedule({ schedule: 'weekly', weekday: 'monday' });
    await sweep.run(context, MONDAY);
    expect(asked[0].reference).toBe('b1');
  });

  it('never pays a booking twice nor skips one when the schedule changes', async () => {
    const { sweep, account, asked, context } = setup([payment('b1', 100), payment('b2', 200)]);
    account.setSchedule({ schedule: 'weekly', weekday: 'monday' });
    await sweep.run(context, TUESDAY);

    account.setSchedule({ schedule: 'daily' });
    await sweep.run(context, TUESDAY);
    expect(asked.map(a => a.reference)).toEqual(['b1', 'b2']);

    account.setSchedule({ schedule: 'weekly', weekday: 'monday' });
    await sweep.run(context, MONDAY);
    expect(asked).toHaveLength(2);
  });

  it('holds back a weekly payout with a disputed booking, and leaves out one held before it was opened', async () => {
    const { sweep, account, asked, context } = setup([payment('b1', 100), payment('b2', 200, true)]);
    account.setSchedule({ schedule: 'weekly', weekday: 'monday' });
    await sweep.run(context, MONDAY);
    expect(asked.map(a => [a.reference, a.amount])).toEqual([['b1', 100]]);
  });
});
