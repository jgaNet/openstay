import { Exception } from '@Architecture/Domain';

/** Only an account that is a traveller may ask for a quote. */
export class NotATraveller extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'NotATraveller', message: 'Only a traveller may ask for a quote' });
  }
}

/** A quote is given for a published listing only. */
export class ListingNotPublished extends Exception {
  constructor(status: string) {
    super({
      service: 'Booking',
      type: 'ListingNotPublished',
      message: 'A quote is given for a published listing only',
      context: { status },
    });
  }
}

/** A host does not quote a stay at their own listing. */
export class HostCannotQuoteOwnListing extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'HostCannotQuoteOwnListing',
      message: 'A host does not quote their own listing',
    });
  }
}

export class TooManyGuests extends Exception {
  constructor(guests: number, capacity: number) {
    super({
      service: 'Booking',
      type: 'TooManyGuests',
      message: 'The listing does not take that many guests',
      context: { guests, capacity },
    });
  }
}

export class CheckInInThePast extends Exception {
  constructor(checkIn: string) {
    super({
      service: 'Booking',
      type: 'CheckInInThePast',
      message: 'The check-in is today or later',
      context: { checkIn },
    });
  }
}

export class StayShorterThanListingTakes extends Exception {
  constructor(nights: number, minNights: number) {
    super({
      service: 'Booking',
      type: 'StayShorterThanListingTakes',
      message: 'The listing takes stays of at least its shortest number of nights',
      context: { nights, minNights },
    });
  }
}

export class StayLongerThanListingTakes extends Exception {
  constructor(nights: number, maxNights: number) {
    super({
      service: 'Booking',
      type: 'StayLongerThanListingTakes',
      message: 'The listing takes stays of at most its longest number of nights',
      context: { nights, maxNights },
    });
  }
}

/** A night of the stay is blocked by its host, or taken: no quote is given for it. */
export class NightNotBookable extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'NightNotBookable', message: 'A night of the stay cannot be booked' });
  }
}

/** A stay starts with less notice than its listing takes: `days` from today to its check-in, against the notice needed. */
export class NoticeTooShort extends Exception {
  constructor(days: number, minNoticeDays: number) {
    super({
      service: 'Booking',
      type: 'NoticeTooShort',
      message: 'The listing takes stays that start with at least its notice in days',
      context: { days, minNoticeDays },
    });
  }
}

/** A stay starts further ahead than its listing takes: `days` from today to its check-in, against the days ahead allowed. */
export class StartsTooFarAhead extends Exception {
  constructor(days: number, maxAdvanceDays: number) {
    super({
      service: 'Booking',
      type: 'StartsTooFarAhead',
      message: 'The listing takes stays that start at most its days ahead',
      context: { days, maxAdvanceDays },
    });
  }
}

/** A stay starts on a day its listing does not take a stay to start on: `date` is the check-in, `weekday` its day of the week. */
export class CheckInDayNotAllowed extends Exception {
  constructor(date: string, weekday: string) {
    super({
      service: 'Booking',
      type: 'CheckInDayNotAllowed',
      message: 'The listing does not take a stay to start on this day of the week',
      context: { checkIn: date, weekday },
    });
  }
}

/** A stay ends on a day its listing does not take a stay to end on: `date` is the check-out, `weekday` its day of the week. */
export class CheckOutDayNotAllowed extends Exception {
  constructor(date: string, weekday: string) {
    super({
      service: 'Booking',
      type: 'CheckOutDayNotAllowed',
      message: 'The listing does not take a stay to end on this day of the week',
      context: { checkOut: date, weekday },
    });
  }
}

/** The promotion code is not one the listing has, or it has no use left: the stay is not quoted with it, and nothing is booked with it (ADR 47). */
export class PromotionCodeNotAvailable extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'PromotionCodeNotAvailable',
      message: 'The promotion code is not known at this listing, or has no use left',
    });
  }
}

/** A card fee line is a whole number of cents, 1 or more, and a quote carries it once (feature 90). Pricing states it, so this is a programming error. */
export class InvalidCardFee extends Exception {
  constructor(amount: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidCardFee',
      message: 'A card fee is a whole number of cents, 1 or more, and a quote has one line of it at most',
      context: { amount },
    });
  }
}

/** The children of a stay are a whole number of guests, 0 or more: a quote, a booking's stay and a hold count them as they are given. */
export class InvalidChildren extends Exception {
  constructor(children: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidChildren',
      message: 'The children of a stay are a whole number, 0 or more',
      context: { children },
    });
  }
}

/** Children are guests: a stay cannot have more children than guests (feature 91, ADR 90). */
export class MoreChildrenThanGuests extends Exception {
  constructor(children: number, guests: number) {
    super({
      service: 'Booking',
      type: 'MoreChildrenThanGuests',
      message: 'A stay cannot have more children than guests',
      context: { children, guests },
    });
  }
}

/** A free stay is no longer than its host takes one, at most 14 nights (the free-hosting storm). */
export class FreeStayTooLong extends Exception {
  constructor(nights: number, maxNights: number) {
    super({
      service: 'Booking',
      type: 'FreeStayTooLong',
      message: 'This free stay is longer than its host takes one',
      context: { nights, maxNights },
    });
  }
}

/** The sleepers of a stay are a whole number, 0 or more (the event-venues storm). */
export class InvalidSleepers extends Exception {
  constructor(sleepers: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidSleepers',
      message: 'The sleepers are a whole number, 0 or more',
      context: { sleepers },
    });
  }
}

/** A venue receives at most the people its host said (the event-venues storm). */
export class TooManyAttendees extends Exception {
  constructor(attendees: number, receives: number) {
    super({
      service: 'Booking',
      type: 'TooManyAttendees',
      message: `The venue receives at most ${receives} people`,
      context: { attendees, receives },
    });
  }
}

/** A venue sleeps at most the people its host said, and none when it sleeps nobody (the event-venues storm). */
export class TooManySleepers extends Exception {
  constructor(sleepers: number, sleeps: number) {
    super({
      service: 'Booking',
      type: 'TooManySleepers',
      message: `The venue sleeps at most ${sleeps} people`,
      context: { sleepers, sleeps },
    });
  }
}

/** An event at a venue lasts 1 to 3 days (the event-venues storm). */
export class EventTooLong extends Exception {
  constructor(days: number, longest: number) {
    super({
      service: 'Booking',
      type: 'EventTooLong',
      message: `An event lasts at most ${longest} days`,
      context: { days, longest },
    });
  }
}

/**
 * Too many wrong promotion codes were given at this listing today, by this traveller or by callers not signed in (ADR 156): a code
 * is not tried again before tomorrow, and the stay can still be asked without one.
 */
export class TooManyPromotionCodeTries extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'TooManyPromotionCodeTries',
      message:
        'Too many wrong promotion codes were given at this listing today: try again tomorrow, or ask without a code',
    });
  }
}
