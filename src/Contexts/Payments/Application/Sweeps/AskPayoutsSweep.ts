import { ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';

/**
 * The sweep that pays the hosts (docs/adr/0035-payouts-once-per-booking.md). Each paid booking whose check-in has begun (in UTC)
 * gets one live payout, for what it earned, when its host's account is enabled (a failed one is replaced by a new one); every owed
 * payout whose host's account is enabled is then asked of the provider (a disabled account holds what is due), with the booking as the reference and the attempt as the idempotency key, so that asking again never pays twice.
 * A payout held by a dispute (open, or lost) is neither opened nor asked (docs/adr/0041-disputes.md). A provider that refuses leaves the payout owed, and the next sweep asks again. It is not a command: no one asks for it.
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
    for (const payment of await this.payments.findPaidCheckedInBy(day)) {
      await context.withTransaction(() => this.open(payment.bookingId, at));
    }

    let asked = 0;
    for (const owed of await this.payouts.findOwed()) {
      const ask = owed.ask();
      if (!ask) continue;

      // A payout whose payment is disputed, or whose dispute was lost, is held: nothing is asked of the provider for it.
      const payment = await this.payments.findByBooking(ask.bookingId);
      if (payment?.payoutHeld()) continue;

      const account = await this.accounts.findByHost(ask.hostId);
      if (!account || !account.isEnabled()) continue;

      const paid = await this.provider.payOut({
        account: account.providerAccountId,
        amount: ask.amount,
        reference: ask.bookingId,
        idempotencyKey: `payout:${ask.bookingId}:${ask.attempt}`,
      });
      if (paid.isFailure()) continue;

      const result = await context.withTransaction(() => this.keep(ask.bookingId, paid.data.providerPayoutId, context));
      if (result.isSuccess()) asked++;
    }
    return asked;
  }

  /** Opens the booking's payout once, when what it earned is due and its host's account is enabled. */
  private async open(bookingId: string, at: Date): Promise<IResult<unknown>> {
    if (await this.payouts.findLiveByBooking(bookingId)) return Result.ok();

    const payment = await this.payments.findByBooking(bookingId);
    const due = payment?.payoutFor(at);
    if (!due) return Result.ok();

    const account = await this.accounts.findByHost(due.hostId);
    if (!account || !account.isEnabled()) return Result.ok();

    const payout = Payout.open({
      bookingId,
      hostId: due.hostId,
      providerAccountId: account.providerAccountId,
      amount: due.amount,
      attempts: await this.payouts.countFailedByBooking(bookingId),
      at,
    });
    return this.payouts.save(payout);
  }

  /** Keeps the provider's answer: the payout is pending with its id, and `PayoutRequested` is recorded. */
  private async keep(
    bookingId: string,
    providerPayoutId: string,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const payout = await this.payouts.findLiveByBooking(bookingId);
    if (!payout) return Result.ok();

    const requested = payout.requested({ providerPayoutId });
    if (requested.isFailure()) return requested;

    const saved = await this.payouts.save(payout);
    if (saved.isFailure()) return saved;

    publishDomainEvents(payout, context);
    return Result.ok();
  }
}
