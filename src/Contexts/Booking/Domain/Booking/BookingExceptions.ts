import { Exception } from '@Architecture/Domain';

type BookingRule =
  | 'QuoteExpired'
  | 'ListingNotPublished'
  | 'NotTheBookingHost'
  | 'RequestNotWaiting'
  | 'RequestExpired'
  | 'NotABookingParty'
  | 'BookingNotConfirmed';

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

export class NotTheBookingHost extends BookingException {
  constructor(bookingId: string) {
    super('NotTheBookingHost', "Only the listing's host decides a request", { bookingId });
  }
}

export class RequestNotWaiting extends BookingException {
  constructor(bookingId: string, status: string) {
    super('RequestNotWaiting', 'Only a request still waiting for its host is decided', { bookingId, status });
  }
}

export class RequestExpired extends BookingException {
  constructor(bookingId: string, expiresAt: string) {
    super('RequestExpired', 'A request its host did not decide in time is expired', { bookingId, expiresAt });
  }
}

export class NotABookingParty extends BookingException {
  constructor(bookingId: string) {
    super('NotABookingParty', "Only a booking's traveller or its listing's host cancels it", { bookingId });
  }
}

export class BookingNotConfirmed extends BookingException {
  constructor(bookingId: string, status: string) {
    super('BookingNotConfirmed', 'Only a confirmed booking is cancelled, and only once', { bookingId, status });
  }
}
