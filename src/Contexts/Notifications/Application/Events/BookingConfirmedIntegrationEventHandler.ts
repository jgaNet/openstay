import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';

/**
 * The anti-corruption reaction to Booking's confirmed stay: the host of the listing is owed a notice about it. Its own
 * words are the notice's kind and body; Booking's payload is read here and nowhere else in this context. A stay that costs something
 * is booked, not paid: the notice says how long its traveller has left to pay, from Booking's deadline and Akoste's now (the
 * payment-deadline storm).
 */
export class BookingConfirmedIntegrationEventHandler extends EventHandler<BookingConfirmedIntegrationEvent> {
  constructor(
    private readonly owing: NoticeOwing,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingConfirmedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { hostId, bookingId, total, dueBy } = event.payload;
    const left = new Date(dueBy).getTime() - this.clock().getTime();
    const owed = await this.owing.owe({
      kind: 'booking-confirmed',
      hostId,
      bookingId,
      ...(total > 0 && left > 0 ? { payWithinMinutes: Math.max(1, Math.round(left / 60_000)) } : {}),
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
