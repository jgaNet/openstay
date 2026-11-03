import { ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { Payout, PayoutLine } from '@Contexts/Payments/Domain/Payout/Payout';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';

/**
 * The sweep that pays the hosts (docs/adr/0035-payouts-once-per-booking.md, docs/adr/0048-weekly-payouts.md). Each paid booking whose
 * check-in has begun (in UTC) is paid for what it earned, when its host's account is enabled and their schedule allows it: a daily
 * host (the default) gets one live payout per booking; a weekly host gets, on their weekday (UTC) and no other day, one payout for
 * every booking due to them that no live payout pays yet, so changing the schedule never pays a booking twice nor skips one.
 * Every owed payout whose host's account is enabled is then asked of the provider (a disabled account holds what is due), with
 * the payout's reference (the booking's id for one booking, the payout's own id for several) and the attempt as the idempotency key,
 * so that asking again never pays twice. A payout owed stays owed until the provider takes it, whatever the day.
 * A booking held by a dispute (open, or lost) is neither opened nor asked, and holds back the payout it is in (docs/adr/0041-disputes.md).
 * A provider that refuses leaves the payout owed, and the next sweep asks again. It is not a command: no one asks for it.
 */
export class AskPayoutsSweep {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly payouts: IPayoutRepository,
    private readonly accounts: IPayoutAccountRepository,
    private readonly provider: IPaymentProvider,
  ) {}

  /** Opens the payouts due at `at`, then asks for every payout owed; returns how many the provider took, now pending. */
  async run(context: ExecutionContext, at: Date = new Date()): Promise<number> {
    const day = at.toISOString().slice(0, 10);
    const weekly = new Map<string, string[]>();
    for (const payment of await this.payments.findPaidCheckedInBy(day)) {
      const bookingId = payment.bookingId;
      const due = payment.payoutFor(at);
      if (!due || (await this.payouts.findLiveByBooking(bookingId))) continue;

      const account = await this.accounts.findByHost(due.hostId);
      if (!account || !account.isEnabled() || !account.paysAt(at)) continue;

      if (account.isWeekly()) weekly.set(due.hostId, [...(weekly.get(due.hostId) ?? []), bookingId]);
      else await context.withTransaction(() => this.open(due.hostId, [bookingId], at));
    }
    for (const [hostId, bookingIds] of weekly) {
      await context.withTransaction(() => this.open(hostId, bookingIds, at));
    }

    let asked = 0;
    for (const owed of await this.payouts.findOwed()) {
      const ask = owed.ask();
      if (!ask) continue;

      // A payout with a booking whose payment is disputed, or whose dispute was lost, is held: nothing is asked of the provider for it.
      let held = false;
      for (const bookingId of ask.bookingIds) {
        if ((await this.payments.findByBooking(bookingId))?.payoutHeld()) held = true;
      }
      if (held) continue;

      const account = await this.accounts.findByHost(ask.hostId);
      if (!account || !account.isEnabled()) continue;

      const paid = await this.provider.payOut({
        account: account.providerAccountId,
        amount: ask.amount,
        reference: ask.reference,
        idempotencyKey: `payout:${ask.reference}:${ask.attempt}`,
      });
      if (paid.isFailure()) continue;

      const result = await context.withTransaction(() => this.keep(ask.reference, paid.data.providerPayoutId, context));
      if (result.isSuccess()) asked++;
    }
    return asked;
  }

  /**
   * Opens one payout for these bookings of a host, once what each earned is due and the host's account is enabled; a booking a live
   * payout already pays is left to it. Read again here, in the transaction that stores it, whatever was decided before.
   */
  private async open(hostId: string, bookingIds: string[], at: Date): Promise<IResult<unknown>> {
    const account = await this.accounts.findByHost(hostId);
    if (!account || !account.isEnabled()) return Result.ok();

    const bookings: PayoutLine[] = [];
    for (const bookingId of bookingIds) {
      if (await this.payouts.findLiveByBooking(bookingId)) continue;
      const due = (await this.payments.findByBooking(bookingId))?.payoutFor(at);
      if (due && due.hostId === hostId) bookings.push({ bookingId, amount: due.amount });
    }
    if (bookings.length === 0) return Result.ok();

    const payout = Payout.open({
      bookings,
      hostId,
      providerAccountId: account.providerAccountId,
      attempts: bookings.length === 1 ? await this.payouts.countFailedByBooking(bookings[0].bookingId) : 0,
      at,
    });
    return this.payouts.save(payout);
  }

  /** Keeps the provider's answer: the payout is pending with its id, and `PayoutRequested` is recorded. */
  private async keep(
    reference: string,
    providerPayoutId: string,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const payout = await this.payouts.findLiveByReference(reference);
    if (!payout) return Result.ok();

    const requested = payout.requested({ providerPayoutId });
    if (requested.isFailure()) return requested;

    const saved = await this.payouts.save(payout);
    if (saved.isFailure()) return saved;

    publishDomainEvents(payout, context);
    return Result.ok();
  }
}
