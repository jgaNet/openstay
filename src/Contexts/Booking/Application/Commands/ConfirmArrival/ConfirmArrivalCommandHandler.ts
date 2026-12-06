import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

import { ConfirmArrivalCommandEvent } from './ConfirmArrivalCommandEvent';

/**
 * Confirms the arrival of a paid stay for the traveller who made it, from its check-in day on, as the listing's time zone reads it.
 * The arrival is then settled, and Payments releases the host's payout of a card payment (ADR 118).
 */
export class ConfirmArrivalCommandHandler extends CommandHandler<ConfirmArrivalCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly listings: IListingTerms,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ConfirmArrivalCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const booking = await this.bookings.findById(payload.bookingId);
    if (!booking) return Result.fail(new NotFoundException('Booking', 'Booking not found'));

    const arrival = await this.listings.arrivalOf(booking.listingId, booking.checkIn, booking.checkInFrom);
    if (!arrival) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const confirmed = booking.confirmArrival(by.data, this.clock(), arrival.dayStarts);
    if (confirmed.isFailure()) return confirmed;

    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(booking, context);
    return Result.ok();
  }
}
