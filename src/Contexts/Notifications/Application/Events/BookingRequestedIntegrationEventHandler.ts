import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingRequestedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { Delivery } from '@Contexts/Notifications/Domain/Delivery/Delivery';
import { IDeliveryRepository } from '@Contexts/Notifications/Domain/Delivery/Ports/IDeliveryRepository';

/** A booking that was requested owes its host one notice. A booking owed one already is not owed another. */
export class BookingRequestedIntegrationEventHandler extends EventHandler<BookingRequestedIntegrationEvent> {
  constructor(private readonly deliveries: IDeliveryRepository) {
    super();
  }

  async execute(event: BookingRequestedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, hostId } = event.payload;
    if (await this.deliveries.findByBooking(bookingId)) return Result.ok();

    const delivery = Delivery.create({ kind: 'booking-requested', hostId, bookingId });
    if (delivery.isFailure()) return delivery;

    const saved = await this.deliveries.save(delivery.data);
    if (saved.isFailure()) return saved;

    publishDomainEvents(delivery.data, context);
    return Result.ok();
  }
}
