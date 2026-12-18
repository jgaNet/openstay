import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingRequestedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';

/**
 * The reaction to Booking's word that a stay was requested (ADR 177): the first stage of a trip of the traveller's with the
 * booking's dates and no booking takes it (BookingAttached). A booking already in a trip, or no such stage, changes nothing.
 */
export class BookingRequestedIntegrationEventHandler extends EventHandler<BookingRequestedIntegrationEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingRequestedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    const { bookingId, travellerId, checkIn, checkOut } = event.payload;
    // The first stage of a trip of the traveller's, the oldest trip first, with the booking's dates and no booking (ADR 177).
    for (const trip of await this.trips.findByMember(travellerId)) {
      if (!trip.takeBooking({ booking: { bookingId, travellerId, checkIn, checkOut }, at })) continue;
      const saved = await this.trips.save(trip);
      if (saved.isFailure()) return saved;
      publishDomainEvents(trip, context);
      return Result.ok();
    }
    return Result.ok();
  }
}
