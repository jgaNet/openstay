import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { DonationPledgedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { DonationPledgedEvent } from '@Contexts/Sustainability/Domain/Donation/Events/DonationEvents';

/** The policy on a pledged donation: Payments is told, so that it opens the provider's payment of it (request 80). */
export class DonationPledgedHandler extends EventHandler<DonationPledgedEvent> {
  async execute(event: DonationPledgedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      DonationPledgedIntegrationEvent.set({
        donationId: p.donationId,
        accountId: p.accountId,
        bookingId: p.bookingId,
        amount: p.amount,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
