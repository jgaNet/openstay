import { CommandHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

import { RequestOwedPayoutsCommandEvent } from './RequestOwedPayoutsCommandEvent';

/** At most this many payments are opened as payouts, and this many payouts asked of the provider, by one run (ADR 37). */
export const PAYOUT_BATCH = 20;

/**
 * Pays the hosts (ADR 37, ADR 38), in two steps of one transaction. First, each paid payment whose stay has begun, whose host has an
 * enabled payout account and that owes the host something, and whose booking has no live payout, is opened as a payout owed. A
 * booking's failed payouts are counted first: the new one is numbered after them, so it is asked under its own key. Then each payout
 * owed is asked of the provider, to the host's account, under its key for this asking, with the booking as the reference: the
 * provider's answer is checked by the payout, and recorded in the same transaction. A refusal or a silence leaves the payout owed, and
 * the next run asks again; one payout's failure does not stop the others. A payment disputed, or whose dispute was lost, is left out of both
 * steps: its payout is held (ADR 43).
 */
export class RequestOwedPayoutsCommandHandler extends CommandHandler<RequestOwedPayoutsCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly payouts: IPayoutRepository,
    private readonly accounts: IPayoutAccountRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  async execute(_event: RequestOwedPayoutsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const day = new Date().toISOString().slice(0, 10);

    for (const payment of await this.payments.findPayableToHosts(day, PAYOUT_BATCH)) {
      const { hostId } = payment;
      if (hostId === null) continue;

      const amount = payment.hostPayoutOn(day);
      const account = await this.accounts.findByHost(hostId);
      if (amount <= 0 || !account || account.status !== 'enabled') continue;

      const attempt = (await this.payouts.countFailedByBooking(payment.bookingId)) + 1;
      const owed = Payout.owe({
        bookingId: payment.bookingId,
        hostId,
        providerAccountId: account.providerAccountId,
        amount,
        attempt,
      });
      if (owed.isFailure()) continue;

      // A booking that has a live payout already is refused by storage: at most one payout is live for it, whatever the sweep finds.
      await this.payouts.save(owed.data);
    }

    let requested = 0;
    for (const payout of await this.payouts.findOwed(PAYOUT_BATCH)) {
      const account = await this.accounts.findByHost(payout.hostId);
      if (!account || account.status !== 'enabled') continue;

      const asked = await this.provider.payout({
        account: payout.providerAccountId,
        amount: payout.amount,
        reference: payout.bookingId,
        idempotencyKey: payout.idempotencyKey,
      });
      if (asked.isFailure()) continue;

      const pending = payout.requestPayout(asked.data);
      if (pending.isFailure()) continue;

      const saved = await this.payouts.save(payout);
      if (saved.isFailure()) continue;

      publishDomainEvents(payout, context);
      requested += 1;
    }
    return Result.ok({ requested });
  }
}
