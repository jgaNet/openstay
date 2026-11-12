import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { DonationFailedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationPaymentIntegrationEvents';

import { DonationPaymentFailedEvent } from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentEvents';

/** Tells Sustainability, in Payments' own words, that the donation's payment failed: the donor may give again (feature 80). */
export class DonationPaymentFailedHandler extends EventHandler<DonationPaymentFailedEvent> {
  async execute(event: DonationPaymentFailedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { donationId, reason } = event.payload;
    publishIntegrationEvent(DonationFailedIntegrationEvent.set({ donationId, reason }), context);
    return Result.ok();
  }
}
