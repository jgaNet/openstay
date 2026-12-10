import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MonthlyDonationInterruptedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { MonthlyDonationLapsedEvent } from '@Contexts/Sustainability/Domain/MonthlyDonation/MonthlyDonationEvents';

/**
 * The policy on a lapsed monthly donation: it is said in Sustainability's public words, MonthlyDonationInterrupted, so that its donor,
 * who did not ask for it to end, is told (ADR 139).
 */
export class MonthlyDonationLapsedHandler extends EventHandler<MonthlyDonationLapsedEvent> {
  async execute(event: MonthlyDonationLapsedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { monthlyDonationId, accountId, amount, at } = event.payload;
    publishIntegrationEvent(
      MonthlyDonationInterruptedIntegrationEvent.set({ monthlyDonationId, accountId, amount, at }),
      context,
    );
    return Result.ok();
  }
}
