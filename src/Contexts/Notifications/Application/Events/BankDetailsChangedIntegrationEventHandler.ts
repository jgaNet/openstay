import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BankDetailsChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { BankDetailsNoticeOwing } from '@Contexts/Notifications/Domain/BankDetailsNotice/BankDetailsNoticeOwing';

/**
 * The anti-corruption reaction to Payments' word that a host's IBAN changed: the host is owed the notice that tells them, under the
 * change's id (ADR 156). Payments' payload is read here and nowhere else in this context.
 */
export class BankDetailsChangedIntegrationEventHandler extends EventHandler<BankDetailsChangedIntegrationEvent> {
  constructor(private readonly owing: BankDetailsNoticeOwing) {
    super();
  }

  async execute(event: BankDetailsChangedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { changeId, hostId, ibanEnding, changedAt } = event.payload;
    const owed = await this.owing.owe({
      id: `bank-details-${changeId}`,
      kind: 'bank-details-changed',
      accountId: hostId,
      ibanEnding,
      at: changedAt,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
