import { v5 as uuidv5 } from 'uuid';

import { ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IPayoutAccounts } from '@Contexts/Payments/Application/Ports/IPayoutAccounts';
import { IPayouts } from '@Contexts/Payments/Application/Ports/IPayouts';
import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { PaymentStatus } from '@Contexts/Payments/Domain/Payment/PaymentStatus';
import { Payout, PayoutLine } from '@Contexts/Payments/Domain/Payout/Payout';
import { InvalidProviderPayout } from '@Contexts/Payments/Domain/Payout/PayoutExceptions';
import { PayoutAccountStatus } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountStatus';
import { PayoutSchedule, Weekday, weekdayOf } from '@Contexts/Payments/Domain/PayoutAccount/PayoutSchedule';

/** The namespace the references of weekly payouts are named in: OpenStay's own, so a payout's reference is an id of its own (feature 47). */
const WEEKLY_PAYOUT_NAMESPACE = '6b8f3c2e-4d1a-4f7b-9c5e-2a8d7f0e1b93';

/**
 * The sweep that pays each host what its stays earned (ADR 37, feature 47): for every paid booking whose stay has begun by the day of `at`
 * (UTC), the host is paid what was paid, less the provider's fee and less what was refunded, through the host's enabled account, once per
 * booking. A host paid per booking (the default) is paid each booking in a transaction of its own. A host paid weekly is paid, on the
 * weekday of their schedule, everything due to them in one payout that lists its bookings; on other days nothing is paid to them.
 *
 * A booking whose payout the provider failed is owed its payout again, requested as a new one (ADR 38); a booking with a live payout is
 * left alone. A host with no enabled account is waited for, and so is a booking with a refund still owed or pending: the amount is then the
 * one that stands. A lapsed booking is paid nothing. The provider may refuse; the bookings then wait for the next run, under the same key
 * for that attempt, so a payout the provider made before a crash is the one it answers. Each payout is made in a transaction of its own,
 * read afresh, and the composition root runs the sweep on the jobs timer, so it is no command.
 */
export class PayoutsSweep {
  constructor(
    private payments: IPayments,
    private accounts: IPayoutAccounts,
    private payouts: IPayouts,
    private provider: IPaymentProvider,
  ) {}

  /** Pays every host due at `at`; answers how many payouts the provider accepted in this run. */
  async run(context: ExecutionContext, at: Date = new Date()): Promise<number> {
    const day = at.toISOString().slice(0, 10);
    const weekday = weekdayOf(at);
    const due = await this.payments.findPayable(day);

    // The bookings owed, grouped by their host, in the order they were found.
    const owed = new Map<string, string[]>();
    for (const payment of due) {
      const hostId = payment.hostId ?? '';
      owed.set(hostId, [...(owed.get(hostId) ?? []), payment.bookingId]);
    }

    let paid = 0;
    for (const [hostId, bookingIds] of owed) {
      const account = await this.accounts.load(hostId);
      if (!account || account.status !== PayoutAccountStatus.ENABLED) continue;

      if (account.schedule === PayoutSchedule.WEEKLY) {
        if (account.weekday !== weekday) continue;
        const result = await context.withTransaction(() =>
          this.payTogether({ hostId, bookingIds, weekday, schedule: PayoutSchedule.WEEKLY }, context),
        );
        if (this.report(result, bookingIds, context)) paid++;
        continue;
      }

      for (const bookingId of bookingIds) {
        const result = await context.withTransaction(() =>
          this.payTogether({ hostId, bookingIds: [bookingId], weekday, schedule: PayoutSchedule.DAILY }, context),
        );
        if (this.report(result, [bookingId], context)) paid++;
      }
    }
    return paid;
  }

  /** Answers whether a payout was made in this run, and says in the log why a payout waits when the provider refused it. */
  private report(result: IResult<boolean>, bookingIds: string[], context: ExecutionContext): boolean {
    if (result.isFailure()) {
      context.logger?.warn(`The bookings ${bookingIds.join(', ')} were not paid out: ${result.error.message}`, {
        traceId: context.traceId,
      });
      return false;
    }
    return result.data;
  }

  /**
   * Makes one payout for the bookings that are owed now, to the host's account: one booking's own, or the lines of a weekly payout. Answers
   * whether a payout was made: false when the host's schedule is not the one asked for now, or no booking here is owed.
   */
  private async payTogether(
    {
      hostId,
      bookingIds,
      weekday,
      schedule,
    }: { hostId: string; bookingIds: string[]; weekday: Weekday; schedule: PayoutSchedule },
    context: ExecutionContext,
  ): Promise<IResult<boolean>> {
    // The schedule is read afresh, in the transaction: a host who changed it since the sweep began is paid by the schedule they now have.
    const account = await this.accounts.load(hostId);
    if (!account || account.status !== PayoutAccountStatus.ENABLED) return Result.ok(false);
    if (account.schedule !== schedule) return Result.ok(false);
    if (schedule === PayoutSchedule.WEEKLY && account.weekday !== weekday) return Result.ok(false);

    const lines: PayoutLine[] = [];
    for (const bookingId of bookingIds) {
      const payment = await this.payments.loadForBooking(bookingId);
      if (!payment || payment.hostId !== hostId || !this.due(payment)) continue;
      if (await this.payouts.loadLiveForBooking(bookingId)) continue;
      lines.push({ bookingId, amount: payment.payable });
    }
    if (lines.length === 0) return Result.ok(false);

    // A payout of one booking is referenced by the booking, as it always was; one of several by an id of OpenStay's own, named by the host
    // and the bookings, so that a payout asked again after a crash is the one the provider already made (feature 47).
    const reference = lines.length === 1 ? lines[0].bookingId : weeklyReference(hostId, lines);
    // The first payout of a set is keyed by its reference; each later one by its attempt, so the provider makes a new payout for it.
    let attempts = 0;
    for (const line of lines) attempts += await this.payouts.attemptsForBooking(line.bookingId);
    const amount = lines.reduce((sum, line) => sum + line.amount, 0);

    const asked = await this.provider.createPayout({
      account: account.providerAccountId,
      amount,
      reference,
      idempotencyKey: attempts === 0 ? `payout:${reference}` : `payout:${reference}:${attempts + 1}`,
    });
    if (asked.isFailure()) return Result.fail(asked.error);
    if (asked.data.amount !== amount || asked.data.account !== account.providerAccountId) {
      return Result.fail(new InvalidProviderPayout());
    }

    const requested = Payout.request({
      reference,
      hostId,
      accountId: account.providerAccountId,
      lines,
      providerPayoutId: asked.data.id,
      providerStatus: asked.data.status,
    });
    if (requested.isFailure()) return Result.fail(requested.error);
    const saved = await this.payouts.save(requested.data);
    if (saved.isFailure()) return Result.fail(saved.error);
    publishDomainEvents(requested.data, context);
    return Result.ok(true);
  }

  /**
   * A payment whose host is owed something now: paid, not lapsed, its refunds settled, no dispute holding its payout (feature 39), and what
   * is left to pay positive.
   */
  private due(payment: Payment): boolean {
    return (
      payment.status === PaymentStatus.PAID &&
      payment.hostId !== null &&
      !payment.lapsed &&
      payment.refundsSettled &&
      !payment.payoutHeldByDispute &&
      payment.payable > 0
    );
  }
}

/** The reference of a payout of several bookings: an id of OpenStay's, the same for the same host and bookings (feature 47). */
function weeklyReference(hostId: string, lines: PayoutLine[]): string {
  const bookings = lines
    .map(line => line.bookingId)
    .sort()
    .join(',');
  return uuidv5(`${hostId}|${bookings}`, WEEKLY_PAYOUT_NAMESPACE);
}
