import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripBookings } from '@Contexts/Trips/Application/Ports/ITripBookings';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';

import { AttachBookingCommandEvent } from './AttachBookingCommandEvent';

/**
 * The traveller of a booking attaches it to a stage of the same dates (ADR 179). Booking states the booking through the port Trips
 * owns; the trip decides. The result is `{ id }`, the stage's.
 */
export class AttachBookingCommandHandler extends CommandHandler<AttachBookingCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly bookings: ITripBookings,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: AttachBookingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());
    const booking = await this.bookings.findBooking(payload.bookingId);
    if (!booking) return Result.fail(new NotFoundException('Trips', 'Booking not found'));

    const attached = trip.attachBooking({ by: caller.data.value, stageId: payload.stageId, booking, at: this.clock() });
    if (attached.isFailure()) return attached;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ id: payload.stageId });
  }
}
