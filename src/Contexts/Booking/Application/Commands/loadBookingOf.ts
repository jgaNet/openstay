import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { NotTheHost } from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';

/**
 * Loads the booking a caller decides on: the traveller who made it and its host read it, and for anyone else it does not
 * exist. Only the host decides, so a traveller who reads it is refused as not the host.
 */
export async function loadBookingOf(
  bookings: IBookingRepository,
  id: string,
  callerId: string,
): Promise<IResult<Booking>> {
  const booking = await bookings.findById(new Id(id));
  if (!booking || (booking.travellerId !== callerId && booking.hostId !== callerId)) {
    return Result.fail(new NotFoundException('Booking', 'Booking not found', { id }));
  }
  if (booking.hostId !== callerId) return Result.fail(new NotTheHost({ listingId: booking.listingId }));
  return Result.ok(booking);
}
