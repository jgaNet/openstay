import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IPaidBookings } from '@Contexts/Messaging/Application/Ports/IPaidBookings';

/**
 * Answers Messaging's IPaidBookings from Booking's read model: whether a booking of the traveller for the listing has a payment
 * `paid` or `declared`, whatever its status now. Messaging owns the question; this is where Booking's answer is read.
 */
export class PaidBookings implements IPaidBookings {
  constructor(private readonly bookings: IBookingQueries) {}

  hasPaid(travellerId: string, listingId: string): Promise<boolean> {
    return this.bookings.hasPaidStay(travellerId, listingId);
  }
}
