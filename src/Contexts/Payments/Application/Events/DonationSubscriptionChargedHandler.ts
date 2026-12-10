import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MonthlyDonationChargedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { DonationSubscriptionChargedEvent } from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscriptionEvents';

/** Tells Sustainability, in its public words, that the provider took a month of a monthly donation, with its fee (ADR 139). */
export class DonationSubscriptionChargedHandler extends EventHandler<DonationSubscriptionChargedEvent> {
  async execute(event: DonationSubscriptionChargedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { monthlyDonationId, chargeId, amount, fee } = event.payload;
    publishIntegrationEvent(
      MonthlyDonationChargedIntegrationEvent.set({ monthlyDonationId, chargeId, amount, fee }),
      context,
    );
    return Result.ok();
  }
}
