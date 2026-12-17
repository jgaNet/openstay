import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingLapsedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';

/**
 * The anti-corruption reaction to Booking's word that a stay was not paid by its deadline and lapsed: its host, who was told it was
 * booked, is owed a notice that its nights are free again (the payment-deadline storm). A fact published before it named the host
 * tells nobody. Booking's payload is read here and nowhere else in this context.
 */
export class BookingLapsedIntegrationEventHandler extends EventHandler<BookingLapsedIntegrationEvent> {
  constructor(private readonly owing: NoticeOwing) {
    super();
  }

  async execute(event: BookingLapsedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, hostId } = event.payload;
    if (!hostId) return Result.ok();
    const owed = await this.owing.owe({ kind: 'booking-lapsed', hostId, bookingId });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
