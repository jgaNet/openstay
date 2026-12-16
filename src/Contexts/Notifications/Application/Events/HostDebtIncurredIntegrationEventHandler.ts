import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { HostDebtIncurredIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { HostDebtNoticeOwing } from '@Contexts/Notifications/Domain/HostDebtNotice/HostDebtNoticeOwing';

/**
 * The anti-corruption reaction to Payments' word that a host owes a refund made after their payout: the host is owed the notice that tells
 * them, under the debt movement's id (ADR 161). Payments' payload is read here and nowhere else in this context.
 */
export class HostDebtIncurredIntegrationEventHandler extends EventHandler<HostDebtIncurredIntegrationEvent> {
  constructor(private readonly owing: HostDebtNoticeOwing) {
    super();
  }

  async execute(event: HostDebtIncurredIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { movementId, hostId, bookingId, amount, currency, owed } = event.payload;
    const made = await this.owing.owe({
      id: `host-debt-${movementId}`,
      kind: 'host-debt-incurred',
      accountId: hostId,
      bookingId,
      amount,
      currency,
      owed,
    });
    if (made.isFailure()) return made;
    if (made.data) publishDomainEvents(made.data, context);
    return Result.ok();
  }
}
