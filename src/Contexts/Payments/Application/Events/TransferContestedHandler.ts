import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { TransferContestedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { TransferContestedEvent } from '@Contexts/Payments/Domain/Payment/PaymentEvents';

/**
 * Tells Booking, in Payments' own words, that the host side contested the transfer: Booking resumes the lapse under the
 * original dueBy (feature 73).
 */
export class TransferContestedHandler extends EventHandler<TransferContestedEvent> {
  async execute(event: TransferContestedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      TransferContestedIntegrationEvent.set({
        proofId: event.payload.proofId,
        bookingId: event.payload.bookingId,
        reason: event.payload.reason,
        contestedAt: event.payload.contestedAt,
      }),
      context,
    );
    return Result.ok();
  }
}
