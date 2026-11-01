import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { NotTheHost } from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { bookingStandingOf } from '@Contexts/Booking/Application/Access/bookingAccess';

/**
 * Loads the booking a caller decides on: the host of its listing and a manager of that listing's organisation decide.
 * Anyone else who is a party or sees the organisation is refused as not the host; anyone else does not exist.
 */
export async function loadBookingOf(
  bookings: IBookingRepository,
  listings: IListingTerms,
  collaborators: ICollaborators,
  id: string,
  callerId: string,
): Promise<IResult<Booking>> {
  const booking = await bookings.findById(new Id(id));
  if (!booking) return Result.fail(new NotFoundException('Booking', 'Booking not found', { id }));

  const standing = await bookingStandingOf(listings, collaborators, booking, callerId);
  if (standing === undefined) return Result.fail(new NotFoundException('Booking', 'Booking not found', { id }));
  if (standing !== 'host' && standing !== 'manager') {
    return Result.fail(new NotTheHost({ listingId: booking.listingId }));
  }
  return Result.ok(booking);
}
