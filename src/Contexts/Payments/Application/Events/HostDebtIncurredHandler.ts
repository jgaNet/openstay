import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { HostDebtIncurredIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { HostDebtIncurredEvent } from '@Contexts/Payments/Domain/HostDebt/HostDebtEvents';

/**
 * Tells Notifications, in Payments' own words, that a host owes a refund made after their payout, so that the host hears why their next
 * payouts are reduced (ADR 161). Published through the outbox, in the transaction that recorded the debt.
 */
export class HostDebtIncurredHandler extends EventHandler<HostDebtIncurredEvent> {
  async execute(event: HostDebtIncurredEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { movementId, hostId, bookingId, amount, currency, owed, at } = event.payload;
    publishIntegrationEvent(
      HostDebtIncurredIntegrationEvent.set({ movementId, hostId, bookingId, amount, currency, owed, incurredAt: at }),
      context,
    );
    return Result.ok();
  }
}
