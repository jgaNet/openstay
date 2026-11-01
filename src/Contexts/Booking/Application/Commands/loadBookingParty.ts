import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

/**
 * Loads the booking a caller cancels: the traveller who made it and its host both may, and for anyone else it does not
 * exist. Unlike `loadBookingOf`, which only the host decides on, both parties are let through here.
 */
export async function loadBookingParty(
  bookings: IBookingRepository,
  id: string,
  callerId: string,
): Promise<IResult<Booking>> {
  const booking = await bookings.findById(new Id(id));
  if (!booking || (booking.travellerId !== callerId && booking.hostId !== callerId)) {
    return Result.fail(new NotFoundException('Booking', 'Booking not found', { id }));
  }
  return Result.ok(booking);
}
