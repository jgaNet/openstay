import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { CancelBookingCommandEvent } from '@Contexts/Booking/Application/Commands/CancelBooking/CancelBookingCommandEvent';
import { IBookings } from '@Contexts/Booking/Application/Ports/IBookings';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';

/**
 * A traveller or the host cancels a confirmed booking: the booking says what is refundable and that it is owed, and the
 * calendar frees the nights it held, in the same transaction (ADR 9). Anyone else is told the booking is not found, as the
 * reads and the decisions do (ADR 7, ADR 8).
 */
export class CancelBookingCommandHandler extends CommandHandler<CancelBookingCommandEvent> {
  constructor(
    private bookings: IBookings,
    private calendars: IListingCalendars,
  ) {
    super();
  }

  async execute({ payload }: CancelBookingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const booking = await this.bookings.load(payload.bookingId);
    if (!booking || (booking.travellerId !== who && booking.hostId !== who)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }

    const cancelled = booking.cancel({ actorId: who });
    if (cancelled.isFailure()) return cancelled;

    const range = NightRange.create({ from: booking.checkIn, to: booking.checkOut });
    if (range.isFailure()) return range;

    const calendar = await this.calendars.load(booking.listingId);
    if (!calendar) return Result.fail(new NotFoundException('Booking', 'Calendar not found'));
    calendar.releaseNights({ bookingId: booking._id.value, range: range.data });

    const savedBooking = await this.bookings.save(booking);
    if (savedBooking.isFailure()) return savedBooking;
    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    this.publishDomainEvents(booking, context);
    this.publishDomainEvents(calendar, context);
    return Result.ok();
  }
}
