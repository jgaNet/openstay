import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { DepositHoldFailedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DepositIntegrationEvents';

import { DepositHoldFailedEvent } from '@Contexts/Payments/Domain/Deposit/DepositEvents';

/** Tells Notifications, in Payments' own words, that a venue's deposit could not be held: the traveller and the host are told (the event-venues storm). */
export class DepositHoldFailedHandler extends EventHandler<DepositHoldFailedEvent> {
  async execute(event: DepositHoldFailedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { depositId, bookingId, travellerId, hostId, amount, currency, reason, attempt } = event.payload;
    publishIntegrationEvent(
      DepositHoldFailedIntegrationEvent.set({
        depositId,
        bookingId,
        travellerId,
        hostId,
        amount,
        currency,
        reason,
        attempt,
      }),
      context,
    );
    return Result.ok();
  }
}
