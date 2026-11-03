import { ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IPayoutAccounts } from '@Contexts/Payments/Application/Ports/IPayoutAccounts';
import { IPayouts } from '@Contexts/Payments/Application/Ports/IPayouts';
import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { PaymentStatus } from '@Contexts/Payments/Domain/Payment/PaymentStatus';
import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';
import { InvalidProviderPayout } from '@Contexts/Payments/Domain/Payout/PayoutExceptions';
import { PayoutAccountStatus } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountStatus';

/**
 * The sweep that pays each host what its stays earned (ADR 37): for every paid booking whose stay has begun by the day of `at` (UTC), the
 * host is paid what was paid, less the provider's fee and less what was refunded, through the host's enabled account, once per booking.
 * A booking whose payout the provider failed is owed its payout again, requested as a new one (ADR 38); a booking with a live payout is
 * left alone. A host with no enabled account is waited for, and so is a booking with a refund still owed or pending: the amount is then the
 * one that stands. A lapsed booking is paid nothing. The provider may refuse; the booking then waits for the next run, under the same key
 * for that attempt, so a payout the provider made before a crash is the one it answers. Each booking is paid in a transaction of its own, read afresh, and the
 * composition root runs it on the jobs timer, so it is no command.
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
    const due = await this.payments.findPayable(day);

    let paid = 0;
    for (const payment of due) {
      const result = await context.withTransaction(() => this.payOne(payment.bookingId, context));
      if (result.isFailure()) {
        context.logger?.warn(`The booking ${payment.bookingId} was not paid out: ${result.error.message}`, {
          traceId: context.traceId,
        });
      } else if (result.data) {
        paid++;
      }
    }
    return paid;
  }

  /** Answers whether the host was paid for this booking in this run: false when the booking is not due now, or the payout waits. */
  private async payOne(bookingId: string, context: ExecutionContext): Promise<IResult<boolean>> {
    const payment = await this.payments.loadForBooking(bookingId);
    if (!payment || !this.due(payment)) return Result.ok(false);
    if (await this.payouts.loadLiveForBooking(bookingId)) return Result.ok(false);

    const account = await this.accounts.load(payment.hostId ?? '');
    if (!account || account.status !== PayoutAccountStatus.ENABLED) return Result.ok(false);

    // The first payout of a booking is keyed by the booking; each later one by its attempt, so the provider makes a new payout for it.
    const attempt = await this.payouts.attemptsForBooking(bookingId);
    const amount = payment.payable;
    const asked = await this.provider.createPayout({
      account: account.providerAccountId,
      amount,
      reference: bookingId,
      idempotencyKey: attempt === 0 ? `payout:${bookingId}` : `payout:${bookingId}:${attempt + 1}`,
    });
    if (asked.isFailure()) return Result.fail(asked.error);
    if (asked.data.amount !== amount || asked.data.account !== account.providerAccountId) {
      return Result.fail(new InvalidProviderPayout());
    }

    const requested = Payout.request({
      bookingId,
      hostId: payment.hostId ?? '',
      accountId: account.providerAccountId,
      amount,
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
