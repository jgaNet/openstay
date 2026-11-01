import { DomainEvent } from '@Architecture/Domain';

/** A stay was booked and is confirmed: the fact the Booking aggregate records when it is created. */
export class BookingConfirmedEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
}> {}
