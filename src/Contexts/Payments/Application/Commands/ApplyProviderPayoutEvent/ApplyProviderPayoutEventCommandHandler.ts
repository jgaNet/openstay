import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { ApplyProviderPayoutEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderPayoutEvent/ApplyProviderPayoutEventEventCommandEvent';
import { providerMoment } from '@Contexts/Payments/Application/ProviderMoment';
import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';
import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';

/**
 * The provider's word about a payout becomes what OpenStay believes: `payout.paid` makes the payout paid, and `payout.failed` makes
 * it failed, and a new payout replaces it. The payout is the one the webhook's `reference` names: the booking it pays for, or the payout's own id when it pays several. A word whose body does not say
 * what it must, a payout nobody here opened, or any other event is ignored, not refused: the provider is told it was handled.
 * Each event is applied once, by its id, in the transaction that applies it (docs/adr/0031-webhooks-as-they-come.md).
 */
export class ApplyProviderPayoutEventCommandHandler extends CommandHandler<ApplyProviderPayoutEventEventCommandEvent> {
  constructor(
    private readonly payouts: IPayoutRepository,
    private readonly events: IProviderEvents,
  ) {
    super();
  }

  async execute(
    event: ApplyProviderPayoutEventEventCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const { id: eventId, type, created, data } = event.payload;
    if (typeof eventId !== 'string' || typeof data !== 'object' || data === null) return Result.ok();
    if (type !== 'payout.paid' && type !== 'payout.failed') return Result.ok();

    const { id, amount, reference } = data as { id?: unknown; amount?: unknown; reference?: unknown };
    if (typeof id !== 'string' || typeof reference !== 'string') return Result.ok();

    const payout = await this.payouts.findLiveByReference(reference);
    if (!payout) return Result.ok();

    if (!(await this.events.recordOnce(eventId, type))) return Result.ok();

    const told: IResult =
      type === 'payout.paid'
        ? typeof amount === 'number' && Number.isInteger(amount)
          ? payout.paid({ providerPayoutId: id, amount, at: providerMoment(created) })
          : Result.ok()
        : payout.failed({ providerPayoutId: id });
    return this.keep(payout, told, context);
  }

  private async keep(payout: Payout, told: IResult, context: ExecutionContext): Promise<IResult<unknown>> {
    if (told.isFailure()) return told;

    const saved = await this.payouts.save(payout);
    if (saved.isFailure()) return saved;

    publishDomainEvents(payout, context);
    return Result.ok();
  }
}
