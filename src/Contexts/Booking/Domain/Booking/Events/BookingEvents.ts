import { DomainEvent } from '@Architecture/Domain';

import { QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteLine';

/** A traveller booked a stay from their quote and it is confirmed, at the quote's lines and policy. */
export class BookingConfirmedEvent extends DomainEvent<{
  bookingId: string;
  quoteId: string;
  travellerId: string;
  hostId: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
}> {}
