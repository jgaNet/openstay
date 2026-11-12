import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { DonationPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DonationPaymentIntegrationEvents';

import { DonationPaymentSucceededEvent } from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentEvents';

/** Tells Sustainability, in Payments' own words, that the donation is paid, with the provider's fee (feature 80). */
export class DonationPaymentSucceededHandler extends EventHandler<DonationPaymentSucceededEvent> {
  async execute(event: DonationPaymentSucceededEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { donationId, amount, fee } = event.payload;
    publishIntegrationEvent(DonationPaidIntegrationEvent.set({ donationId, amount, fee }), context);
    return Result.ok();
  }
}
