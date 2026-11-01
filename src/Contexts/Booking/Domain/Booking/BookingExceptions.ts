import { Exception } from '@Architecture/Domain';

type BookingRule = 'QuoteExpired' | 'ListingNotPublished';

/** Every refusal of a booking, one `type` per rule; a night taken since the quote is the calendar's. */
export class BookingException extends Exception {
  constructor(type: BookingRule, message: string, context?: unknown) {
    super({ service: 'Booking', type, message, context });
  }
}

export class QuoteExpired extends BookingException {
  constructor(quoteId: string, validUntil: string) {
    super('QuoteExpired', 'A stay is booked from a quote that is still valid', { quoteId, validUntil });
  }
}

export class ListingNotPublished extends BookingException {
  constructor(listingId: string) {
    super('ListingNotPublished', 'Only a published listing is booked', { listingId });
  }
}
