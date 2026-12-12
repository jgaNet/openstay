import { Exception } from '@Architecture/Domain';

/** A night range is two days, from its first night to the night before its last: at least 1 night, at most 365. */
export class InvalidNightRange extends Exception {
  constructor(from: unknown, to: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidNightRange',
      message:
        'A range of nights runs from a day to a later one, at least 1 and at most 365 nights, written YYYY-MM-DD',
      context: { from, to },
    });
  }
}

/** Only the host of a listing blocks and frees its nights. */
export class NotTheListingHost extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'NotTheListingHost', message: 'Only the host of a listing blocks its nights' });
  }
}

/** A night of the stay is blocked by the host or already taken by another booking: the nights are not taken. */
export class NightsNotAvailable extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NightsNotAvailable',
      message: 'A night of the stay is no longer available',
    });
  }
}

/** A host does not block a night a traveller has booked. */
export class NightsAlreadyBooked extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NightsAlreadyBooked',
      message: 'A night of the range is booked, and a booked night cannot be blocked',
    });
  }
}

/** A request is accepted only while its nights are still held for it: they were freed, or never held. */
export class NightsNotHeld extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NightsNotHeld',
      message: 'The nights of the request are no longer held for it',
    });
  }
}

/** A bulk change names no listing at all: there is nothing to change, so the request is refused rather than done. */
export class NoListingNamed extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NoListingNamed',
      message: 'A change to several listings names at least one listing',
    });
  }
}

/** Confirming the nights would pass the city's cap on nights a listing may be let in a calendar year: the booking is refused (feature 93). */
export class NightCapReached extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NightCapReached',
      message: 'The nights would pass the most nights the city lets a listing be booked for in a year',
    });
  }
}

/** A year is written as four digits, YYYY, and names a calendar year (feature 93). */
export class InvalidYear extends Exception {
  constructor(year: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidYear',
      message: 'A year is written as four digits, YYYY',
      context: { year },
    });
  }
}

/** A secret address is at least 32 letters and digits, and does not contain the listing's id (feature 95). */
export class InvalidCalendarLink extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'InvalidCalendarLink',
      message: 'A calendar address is at least 32 letters and digits, and does not contain the listing',
    });
  }
}

/** An outside calendar is given by an `http://` or `https://` address (feature 96). */
export class InvalidOutsideCalendarUrl extends Exception {
  constructor(url: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidOutsideCalendarUrl',
      message: 'An outside calendar is an http:// or https:// address',
      context: { url },
    });
  }
}

/** A listing follows at most 10 outside calendars (feature 96). */
export class TooManyOutsideCalendars extends Exception {
  constructor(count: number) {
    super({
      service: 'Booking',
      type: 'TooManyOutsideCalendars',
      message: 'A listing follows at most 10 outside calendars',
      context: { count },
    });
  }
}

/**
 * The stay is shorter than the least number of nights its arrival night asks of a stay arriving then (the hotel-distribution storm): the
 * stay is refused, beside the listing's own stay limits.
 */
export class StayTooShortFromArrival extends Exception {
  constructor(arrival: string, minNights: number) {
    super({
      service: 'Booking',
      type: 'StayTooShortFromArrival',
      message: 'A stay arriving that night is at least that many nights',
      context: { arrival, minNights },
    });
  }
}

/** No stay may arrive on that night (the hotel-distribution storm): the stay is refused. */
export class ClosedToArrival extends Exception {
  constructor(arrival: string) {
    super({
      service: 'Booking',
      type: 'ClosedToArrival',
      message: 'No stay may arrive on that day',
      context: { arrival },
    });
  }
}

/** No stay may leave on that day (the hotel-distribution storm): the stay is refused. */
export class ClosedToDeparture extends Exception {
  constructor(departure: string) {
    super({
      service: 'Booking',
      type: 'ClosedToDeparture',
      message: 'No stay may leave on that day',
      context: { departure },
    });
  }
}

/** A stay's least number of nights from an arrival night is a whole number from 1 to 365, or none (the hotel-distribution storm). */
export class InvalidNightRestriction extends Exception {
  constructor(minNightsFromArrival: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidNightRestriction',
      message: "A stay's least number of nights from an arrival night is a whole number from 1 to 365, or none",
      context: { minNightsFromArrival },
    });
  }
}
