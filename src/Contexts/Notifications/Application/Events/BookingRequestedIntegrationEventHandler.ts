import { Result } from '@Architecture/Domain';
import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { BookingRequestedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { Delivery } from '@Contexts/Notifications/Domain/Delivery/Delivery';
import { IDeliveryRepository } from '@Contexts/Notifications/Domain/Delivery/Ports/IDeliveryRepository';

/**
 * Booking says a booking was requested: its host is owed a notice (storm notify-the-host). A fact
 * heard again after a crash finds the delivery it already made: a booking is owed one notice, never two.
 */
export class BookingRequestedIntegrationEventHandler extends EventHandler<BookingRequestedIntegrationEvent> {
  constructor(private readonly deliveries: IDeliveryRepository) {
    super();
  }

  async execute({ payload }: BookingRequestedIntegrationEvent, context: ExecutionContext) {
    if (await this.deliveries.findByBooking(payload.bookingId)) return Result.ok();
    const owed = Delivery.owe({ kind: 'booking-requested', hostId: payload.hostId, bookingId: payload.bookingId });
    if (owed.isFailure()) return owed;
    const saved = await this.deliveries.save(owed.data);
    if (saved.isFailure()) return saved;
    publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
