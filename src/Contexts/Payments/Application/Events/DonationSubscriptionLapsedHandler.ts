import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MonthlyDonationLapsedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { DonationSubscriptionLapsedEvent } from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscriptionEvents';

/** Tells Sustainability, in its public words, that the provider gave up a monthly donation nobody had stopped (ADR 139). */
export class DonationSubscriptionLapsedHandler extends EventHandler<DonationSubscriptionLapsedEvent> {
  async execute(event: DonationSubscriptionLapsedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { monthlyDonationId, reason } = event.payload;
    publishIntegrationEvent(MonthlyDonationLapsedIntegrationEvent.set({ monthlyDonationId, reason }), context);
    return Result.ok();
  }
}
