import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { TransferProofSentIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { TransferProofSentEvent } from '@Contexts/Payments/Domain/Payment/PaymentEvents';

/**
 * Tells Booking, in Payments' own words, that the traveller sent a proof of transfer: Booking holds the lapse while the host side
 * checks it, the lapse staying Booking's own rule (feature 73).
 */
export class TransferProofSentHandler extends EventHandler<TransferProofSentEvent> {
  async execute(event: TransferProofSentEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      TransferProofSentIntegrationEvent.set({
        proofId: event.payload.proofId,
        bookingId: event.payload.bookingId,
        sentAt: event.payload.sentAt,
      }),
      context,
    );
    return Result.ok();
  }
}
