import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingDatesChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';

/**
 * The reaction to Booking's word that a booking moved to other dates (ADR 179): each stage it is attached to follows
 * (StageDatesFollowed), and its trip's days widen to hold it. Said twice, recorded once.
 */
export class BookingDatesChangedIntegrationEventHandler extends EventHandler<BookingDatesChangedIntegrationEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingDatesChangedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    const { bookingId, checkIn, checkOut } = event.payload;
    for (const trip of await this.trips.findByBooking(bookingId)) {
      if (!trip.bookingMoved({ bookingId, checkIn, checkOut, at })) continue;
      const saved = await this.trips.save(trip);
      if (saved.isFailure()) return saved;
      publishDomainEvents(trip, context);
    }
    return Result.ok();
  }
}
