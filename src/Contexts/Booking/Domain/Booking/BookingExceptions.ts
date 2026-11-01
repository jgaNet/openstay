import { Exception } from '@Architecture/Domain';

const SERVICE = 'Booking';

/** A booking is made on a listing that is published. */
export class ListingNotPublished extends Exception {
  constructor({ listingId }: { listingId: string }) {
    super({
      service: SERVICE,
      type: 'ListingNotPublished',
      message: 'A listing that is no longer published cannot be booked',
      context: { listingId },
    });
  }
}

/** A quote can be booked only while it is valid. */
export class QuoteExpired extends Exception {
  constructor({ quoteId, validUntil }: { quoteId: string; validUntil: string }) {
    super({
      service: SERVICE,
      type: 'QuoteExpired',
      message: 'A quote can be booked only while it is valid',
      context: { quoteId, validUntil },
    });
  }
}

/** An Idempotency-Key is a non-blank text of at most 255 characters. */
export class IdempotencyKeyInvalid extends Exception {
  constructor({ length }: { length: number }) {
    super({
      service: SERVICE,
      type: 'IdempotencyKeyInvalid',
      message: 'An Idempotency-Key is a non-blank text of at most 255 characters',
      context: { length },
    });
  }
}
