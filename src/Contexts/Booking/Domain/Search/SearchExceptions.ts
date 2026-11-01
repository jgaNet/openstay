import { Exception } from '@Architecture/Domain';

type SearchRule = 'MissingCity' | 'IncompleteStay' | 'InvalidDate' | 'EmptyStay' | 'InvalidGuests';

/** Every refusal of a search that makes no sense, one `type` per rule. */
export class SearchException extends Exception {
  constructor(type: SearchRule, message: string, context?: unknown) {
    super({ service: 'Booking', type, message, context });
  }
}

export class MissingCity extends SearchException {
  constructor(city: unknown) {
    super('MissingCity', 'A search names a city', { city });
  }
}

export class IncompleteStay extends SearchException {
  constructor(checkIn: unknown, checkOut: unknown) {
    super('IncompleteStay', 'A stay gives both a check-in and a check-out, or neither', { checkIn, checkOut });
  }
}

export class InvalidDate extends SearchException {
  constructor(date: unknown) {
    super('InvalidDate', 'A date is a calendar day written YYYY-MM-DD', { date });
  }
}

export class EmptyStay extends SearchException {
  constructor(checkIn: string, checkOut: string) {
    super('EmptyStay', 'A check-out comes after the check-in: a stay is at least one night', { checkIn, checkOut });
  }
}

export class InvalidGuests extends SearchException {
  constructor(guests: unknown) {
    super('InvalidGuests', 'A number of guests is a whole number of at least 1', { guests });
  }
}
