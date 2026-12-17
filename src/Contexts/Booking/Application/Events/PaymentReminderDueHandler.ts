import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { PaymentReminderDueIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { PaymentReminderDueEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Translates the fact that a booking's payment is close to its deadline into Booking's published language: Notifications reminds the
 * traveller (the payment-deadline storm). It runs in a transaction of its own, and the integration event is durable with it.
 */
export class PaymentReminderDueHandler extends EventHandler<PaymentReminderDueEvent> {
  async execute(event: PaymentReminderDueEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, travellerId, hostId, dueBy } = event.payload;
    publishIntegrationEvent(PaymentReminderDueIntegrationEvent.set({ bookingId, travellerId, hostId, dueBy }), context);
    return Result.ok();
  }
}
