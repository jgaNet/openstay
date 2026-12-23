import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingRequestWithdrawnIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingRequestWithdrawnIntegrationEvents';

import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';

/**
 * The reaction to Booking's word that a request was withdrawn by its traveller before its host answered (the withdraw-a-request storm): it will never be a stay, so each stage it is
 * attached to stays, marked no longer booked, with its visits, as for a cancellation (StageBookingCancelled). Said twice, recorded once.
 */
export class BookingRequestWithdrawnIntegrationEventHandler extends EventHandler<BookingRequestWithdrawnIntegrationEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingRequestWithdrawnIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    for (const trip of await this.trips.findByBooking(event.payload.bookingId)) {
      if (!trip.bookingCancelled({ bookingId: event.payload.bookingId, at })) continue;
      const saved = await this.trips.save(trip);
      if (saved.isFailure()) return saved;
      publishDomainEvents(trip, context);
    }
    return Result.ok();
  }
}
