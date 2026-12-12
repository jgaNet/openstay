import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { DepositHoldFailedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DepositIntegrationEvents';

import { DepositNoticeOwing } from '@Contexts/Notifications/Domain/DepositNotice/DepositNoticeOwing';

/**
 * The anti-corruption reaction to Payments' word that a venue's deposit could not be held (the event-venues storm): the traveller and the
 * host are each owed the notice that tells them, once per failed hold. Payments' payload is read here and nowhere else in this context.
 */
export class DepositHoldFailedIntegrationEventHandler extends EventHandler<DepositHoldFailedIntegrationEvent> {
  constructor(private readonly owing: DepositNoticeOwing) {
    super();
  }

  async execute(event: DepositHoldFailedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { depositId, bookingId, travellerId, hostId, amount, currency, attempt } = event.payload;
    for (const [side, accountId] of [
      ['traveller', travellerId],
      ['host', hostId],
    ] as const) {
      const owed = await this.owing.owe({
        id: `deposit-${depositId}-${attempt}-${side}`,
        kind: 'deposit-hold-failed',
        accountId,
        bookingId,
        side,
        amount,
        currency,
      });
      if (owed.isFailure()) return owed;
      if (owed.data) publishDomainEvents(owed.data, context);
    }
    return Result.ok();
  }
}
