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

/** A booking is accepted or declined only while it waits for its host's decision. */
export class RequestNotWaiting extends Exception {
  constructor({ bookingId, status }: { bookingId: string; status: string }) {
    super({
      service: SERVICE,
      type: 'RequestNotWaiting',
      message: 'Only a request waiting for its host can be accepted or declined',
      context: { bookingId, status },
    });
  }
}

/** A request its host did not decide in time has expired: it cannot be accepted or declined any more. */
export class RequestExpired extends Exception {
  constructor({ bookingId, expiresAt }: { bookingId: string; expiresAt?: string }) {
    super({
      service: SERVICE,
      type: 'RequestExpired',
      message: 'A request its host did not decide in time has expired',
      context: { bookingId, expiresAt },
    });
  }
}

/** A request expires only once its time has passed. */
export class RequestNotExpired extends Exception {
  constructor({ bookingId }: { bookingId: string }) {
    super({
      service: SERVICE,
      type: 'RequestNotExpired',
      message: 'A request expires only once its time has passed',
      context: { bookingId },
    });
  }
}

/** A booking is cancelled only once, and only while it is confirmed. */
export class BookingNotCancellable extends Exception {
  constructor({ bookingId, status }: { bookingId: string; status: string }) {
    super({
      service: SERVICE,
      type: 'BookingNotCancellable',
      message: 'Only a confirmed booking can be cancelled, and only once',
      context: { bookingId, status },
    });
  }
}

/** A booking's dates change only while it is confirmed: a request waiting for its host, or a cancelled booking, does not. */
export class BookingNotChangeable extends Exception {
  constructor({ bookingId, status }: { bookingId: string; status: string }) {
    super({
      service: SERVICE,
      type: 'BookingNotChangeable',
      message: 'Only a confirmed booking can change its dates',
      context: { bookingId, status },
    });
  }
}

/** Only the traveller who made a booking changes its dates. */
export class NotTheTraveller extends Exception {
  constructor({ bookingId }: { bookingId: string }) {
    super({
      service: SERVICE,
      type: 'NotTheTraveller',
      message: 'Only the traveller who made the booking can change its dates',
      context: { bookingId },
    });
  }
}

/** A booking whose payment is under way or made cannot move its dates: the traveller pays it as it stands, or has paid. */
export class BookingPaymentStarted extends Exception {
  constructor({ bookingId, paymentStatus }: { bookingId: string; paymentStatus: string }) {
    super({
      service: SERVICE,
      type: 'BookingPaymentStarted',
      message: 'The payment of this booking is under way or made: its dates cannot change',
      context: { bookingId, paymentStatus },
    });
  }
}

/** Only a confirmed booking that is not paid, and whose deadline has passed, lapses. */
export class BookingNotLapsable extends Exception {
  constructor({ bookingId, status }: { bookingId: string; status: string }) {
    super({
      service: 'Booking',
      type: 'BookingNotLapsable',
      message: 'This booking does not lapse: it is not an unpaid confirmed booking past its deadline',
      context: { bookingId, status },
    });
  }
}
