import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MonthlyDonationAmountChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { MonthlyDonationAmountChangedEvent } from '@Contexts/Sustainability/Domain/MonthlyDonation/MonthlyDonationEvents';

/** The policy on a new monthly amount: Payments is told, so that the provider takes it from the next month on (ADR 139). */
export class MonthlyDonationAmountChangedHandler extends EventHandler<MonthlyDonationAmountChangedEvent> {
  async execute(event: MonthlyDonationAmountChangedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { monthlyDonationId, accountId, amount, at } = event.payload;
    publishIntegrationEvent(
      MonthlyDonationAmountChangedIntegrationEvent.set({ monthlyDonationId, accountId, amount, at }),
      context,
    );
    return Result.ok();
  }
}
