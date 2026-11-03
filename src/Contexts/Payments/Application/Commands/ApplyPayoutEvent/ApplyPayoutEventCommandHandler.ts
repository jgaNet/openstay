import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, Result } from '@Architecture/Domain';

import { ApplyPayoutEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPayoutEvent/ApplyPayoutEventCommandEvent';
import { IPayouts } from '@Contexts/Payments/Application/Ports/IPayouts';
import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';

/**
 * The provider's word about a payout, believed and applied once (ADR 37). A payout.paid marks the payout OpenStay made as paid; a
 * payout.failed is logged and leaves it as it is, since a payout is made once and is not asked again. A payout OpenStay did not make is
 * ignored and answered as handled. Each event's id is kept in the transaction that applies it.
 */
export class ApplyPayoutEventCommandHandler extends CommandHandler<ApplyPayoutEventCommandEvent> {
  constructor(
    private payouts: IPayouts,
    private events: IProviderEvents,
  ) {
    super();
  }

  async execute({ payload }: ApplyPayoutEventCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (await this.events.recorded(payload.id)) return Result.ok();

    const providerPayoutId = typeof payload.data?.id === 'string' ? payload.data.id : '';
    const payout = providerPayoutId === '' ? null : await this.payouts.findByProviderPayout(providerPayoutId);
    if (payout) {
      if (payload.type === 'payout.failed') {
        context.logger?.warn(`The provider failed the payout ${providerPayoutId} of booking ${payout.bookingId}`, {
          traceId: context.traceId,
        });
      } else if (payload.type === 'payout.paid') {
        const paid = payout.paid({ providerPayoutId });
        if (paid.isFailure()) return paid;
        const saved = await this.payouts.save(payout);
        if (saved.isFailure()) return saved;
        this.publishDomainEvents(payout, context);
      }
    }

    return this.events.record(payload.id, payload.type);
  }
}
