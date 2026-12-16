import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BankDetailsChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { BankDetailsSetEvent } from '@Contexts/Payments/Domain/BankDetails/BankDetailsEvents';

/**
 * Tells Notifications, in Payments' own words, that a host's IBAN changed, so that the host is told of every change (ADR 156). A change
 * of the holder alone moves no money and says nothing. Published through the outbox, in the transaction that set the details.
 */
export class BankDetailsSetHandler extends EventHandler<BankDetailsSetEvent> {
  async execute(event: BankDetailsSetEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { ibanChanged, changeId, hostId, ibanEnding, at } = event.payload;
    if (!ibanChanged) return Result.ok();
    publishIntegrationEvent(
      BankDetailsChangedIntegrationEvent.set({ changeId, hostId, ibanEnding, changedAt: at }),
      context,
    );
    return Result.ok();
  }
}
