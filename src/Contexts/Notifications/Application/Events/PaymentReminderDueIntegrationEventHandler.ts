import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { PaymentReminderDueIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';

/**
 * The anti-corruption reaction to Booking's word that a booking's payment is close to its deadline: its traveller is owed a reminder
 * of how long they have left to pay, from the deadline and Akoste's now (the payment-deadline storm). A deadline already passed when
 * the word arrives owes nothing: the booking lapses. Booking's payload is read here and nowhere else in this context.
 */
export class PaymentReminderDueIntegrationEventHandler extends EventHandler<PaymentReminderDueIntegrationEvent> {
  constructor(
    private readonly owing: NoticeOwing,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: PaymentReminderDueIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, travellerId, dueBy } = event.payload;
    const left = new Date(dueBy).getTime() - this.clock().getTime();
    if (left <= 0) return Result.ok();
    const owed = await this.owing.owe({
      kind: 'payment-reminder',
      accountId: travellerId,
      bookingId,
      payWithinMinutes: Math.max(1, Math.round(left / 60_000)),
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
