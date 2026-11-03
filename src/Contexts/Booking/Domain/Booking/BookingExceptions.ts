import { Exception } from '@Architecture/Domain';

export class NotYourQuote extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NotYourQuote',
      message: 'Only the traveller who asked for a quote books from it',
    });
  }
}

export class QuoteExpired extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'QuoteExpired', message: 'The quote is no longer valid: ask for a new one' });
  }
}

export class NotTheHostOfBooking extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NotTheHostOfBooking',
      message: 'Only the host of the listing decides a request',
    });
  }
}

export class BookingNotWaiting extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'BookingNotWaiting', message: 'The booking is not waiting for a decision' });
  }
}

export class RequestExpired extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'RequestExpired',
      message: 'The request has expired: nobody can accept or decline it now',
    });
  }
}

export class ListingNoLongerPublished extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'ListingNoLongerPublished', message: 'The listing is no longer published' });
  }
}

export class NotPartyToBooking extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NotPartyToBooking',
      message: 'Only the traveller who made the booking, or its host, cancels it',
    });
  }
}

export class BookingNotConfirmed extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'BookingNotConfirmed',
      message:
        'Only a confirmed booking can be cancelled or have its dates changed, and a cancelled or lapsed one is neither',
    });
  }
}

/** A booking whose payment is under way or paid keeps its dates: the payment was asked for the total they give (ADR 32). */
export class DatesLockedByPayment extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'DatesLockedByPayment',
      message: 'The dates of a booking cannot change once its payment is under way or paid',
    });
  }
}

export class NotTheTravellerOfBooking extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NotTheTravellerOfBooking',
      message: 'Only the traveller who made the booking changes its dates',
    });
  }
}

export class NotAHost extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'NotAHost', message: 'Only a host sees its bookings and occupancy' });
  }
}
