import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ClaimOpenedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/SupportIntegrationEvents';

import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';

/**
 * The anti-corruption reaction to Support's word that a host declared a damage against an event venue's deposit (the event-venues storm):
 * the deposit stays held for the decision, until the provider's hold ends. A claim on a stay, or a booking with no deposit held, is
 * nothing to do here; the same word heard twice changes nothing. It runs in a transaction of its own.
 */
export class ClaimOpenedDepositHandler extends EventHandler<ClaimOpenedIntegrationEvent> {
  constructor(private readonly deposits: IDepositRepository) {
    super();
  }

  async execute(event: ClaimOpenedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (event.payload.kind !== 'damage') return Result.ok();
    const deposit = await this.deposits.findByBooking(event.payload.bookingId);
    if (!deposit) return Result.ok();

    deposit.markDamageClaimed(event.payload.claimId);
    const saved = await this.deposits.save(deposit);
    if (saved.isFailure()) return saved;
    publishDomainEvents(deposit, context);
    return Result.ok();
  }
}
