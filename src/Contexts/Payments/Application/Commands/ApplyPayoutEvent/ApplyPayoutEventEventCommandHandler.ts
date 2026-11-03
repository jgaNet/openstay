import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';

import { ApplyPayoutEventEventCommandEvent } from './ApplyPayoutEventEventCommandEvent';

/** The provider's webhooks about a payout, the only ones this command applies (ADR 37). */
const PAYOUT_EVENTS = ['payout.paid', 'payout.failed'];

/**
 * Applies a payout webhook, once (ADR 37, ADR 38). `payout.paid` makes the pending payout paid: the host has the money. `payout.failed`
 * makes it failed, which is final; the next run opens a new payout for the booking, under its next key, and asks the provider for it.
 * A payout OpenStay does not know is nothing to move.
 * The event is recorded in the transaction that applies it, as every webhook is (ADR 29), so that the provider's sending it again
 * changes nothing.
 */
export class ApplyPayoutEventEventCommandHandler extends CommandHandler<ApplyPayoutEventEventCommandEvent> {
  constructor(
    private readonly payouts: IPayoutRepository,
    private readonly events: IProviderEvents,
  ) {
    super();
  }

  async execute({ payload }: ApplyPayoutEventEventCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (!PAYOUT_EVENTS.includes(payload.type)) return Result.ok();
    if (await this.events.has(payload.id)) return Result.ok();

    const { id, amount } = payload.data;
    if (typeof id === 'string') {
      const payout = await this.payouts.findByProviderPayoutId(id);
      if (payout) {
        if (payload.type === 'payout.failed') {
          payout.receiveFailed();
        } else {
          const paid = payout.receivePaid({ amount });
          if (paid.isFailure()) return paid;
        }
        const saved = await this.payouts.save(payout);
        if (saved.isFailure()) return saved;
        this.publishDomainEvents(payout, context);
      }
    }

    await this.events.record(payload.id);
    return Result.ok();
  }
}
