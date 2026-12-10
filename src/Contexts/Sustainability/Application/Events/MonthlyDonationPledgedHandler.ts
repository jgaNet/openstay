import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MonthlyDonationPledgedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { MonthlyDonationPledgedEvent } from '@Contexts/Sustainability/Domain/MonthlyDonation/MonthlyDonationEvents';

/** The policy on a pledged monthly donation: Payments is told, so that it opens the provider's subscription of it (ADR 139). */
export class MonthlyDonationPledgedHandler extends EventHandler<MonthlyDonationPledgedEvent> {
  async execute(event: MonthlyDonationPledgedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { monthlyDonationId, accountId, amount, at } = event.payload;
    publishIntegrationEvent(
      MonthlyDonationPledgedIntegrationEvent.set({ monthlyDonationId, accountId, amount, at }),
      context,
    );
    return Result.ok();
  }
}
