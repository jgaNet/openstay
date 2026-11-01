import { DomainEvent } from '@Architecture/Domain';

import { QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteLine';

/** A traveller was told what a stay would cost, line by line, valid until `validUntil`. */
export class StayQuotedEvent extends DomainEvent<{
  quoteId: string;
  travellerId: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
  validUntil: string;
}> {}
