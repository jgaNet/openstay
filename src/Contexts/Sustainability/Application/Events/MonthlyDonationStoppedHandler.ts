import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MonthlyDonationStoppedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { MonthlyDonationStoppedEvent } from '@Contexts/Sustainability/Domain/MonthlyDonation/MonthlyDonationEvents';

/** The policy on a stopped monthly donation: Payments is told, so that it ends the provider's subscription (ADR 139). */
export class MonthlyDonationStoppedHandler extends EventHandler<MonthlyDonationStoppedEvent> {
  async execute(event: MonthlyDonationStoppedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { monthlyDonationId, accountId, at } = event.payload;
    publishIntegrationEvent(MonthlyDonationStoppedIntegrationEvent.set({ monthlyDonationId, accountId, at }), context);
    return Result.ok();
  }
}
