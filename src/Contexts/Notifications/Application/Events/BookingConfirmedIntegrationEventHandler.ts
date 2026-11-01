import { Result } from '@Architecture/Domain';
import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { Delivery } from '@Contexts/Notifications/Domain/Delivery/Delivery';
import { IDeliveryRepository } from '@Contexts/Notifications/Domain/Delivery/Ports/IDeliveryRepository';

/**
 * Booking says a booking was confirmed at once: its host is owed a notice (storm notify-the-host). A fact
 * heard again after a crash finds the delivery it already made: a booking is owed one notice, never two.
 */
export class BookingConfirmedIntegrationEventHandler extends EventHandler<BookingConfirmedIntegrationEvent> {
  constructor(private readonly deliveries: IDeliveryRepository) {
    super();
  }

  async execute({ payload }: BookingConfirmedIntegrationEvent, context: ExecutionContext) {
    if (await this.deliveries.findByBooking(payload.bookingId)) return Result.ok();
    const owed = Delivery.owe({ kind: 'booking-confirmed', hostId: payload.hostId, bookingId: payload.bookingId });
    if (owed.isFailure()) return owed;
    const saved = await this.deliveries.save(owed.data);
    if (saved.isFailure()) return saved;
    publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
