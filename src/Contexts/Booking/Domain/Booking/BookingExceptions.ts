import { Exception } from '@Architecture/Domain';

/** A traveller books from a quote of their own. */
export class QuoteNotTheTravellers extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'QuoteNotTheTravellers',
      message: 'A traveller books from a quote of their own',
    });
  }
}

/** A quote is booked from while it is valid. */
export class QuoteExpired extends Exception {
  constructor(validUntil: string) {
    super({
      service: 'Booking',
      type: 'QuoteExpired',
      message: 'The quote is no longer valid',
      context: { validUntil },
    });
  }
}

/** A stay is booked at a published listing only. */
export class ListingNoLongerPublished extends Exception {
  constructor(status: string) {
    super({
      service: 'Booking',
      type: 'ListingNoLongerPublished',
      message: 'A stay is booked at a published listing only',
      context: { status },
    });
  }
}

/** A key that identifies a booking request is text of 1 to 255 characters. */
export class InvalidIdempotencyKey extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'InvalidIdempotencyKey',
      message: 'An Idempotency-Key is text of 1 to 255 characters',
    });
  }
}
