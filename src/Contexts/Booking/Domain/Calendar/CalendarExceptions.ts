import { Exception } from '@Architecture/Domain';

type CalendarRule = 'EmptyRange' | 'RangeTooLong' | 'NotTheListingHost' | 'NightsBooked';

/** Every refusal of a listing's calendar, one `type` per rule. */
export class CalendarException extends Exception {
  constructor(type: CalendarRule, message: string, context?: unknown) {
    super({ service: 'Booking', type, message, context });
  }
}

export class EmptyRange extends CalendarException {
  constructor(from: string, to: string) {
    super('EmptyRange', 'A range of nights ends after it starts: it is at least one night', { from, to });
  }
}

export class RangeTooLong extends CalendarException {
  constructor(from: string, to: string) {
    super('RangeTooLong', 'A range of nights is at most 365 nights', { from, to });
  }
}

export class NotTheListingHost extends CalendarException {
  constructor(listingId: string) {
    super('NotTheListingHost', "Only its host changes a listing's calendar", { listingId });
  }
}

export class NightsBooked extends CalendarException {
  constructor(listingId: string, nights: string[]) {
    super('NightsBooked', 'A host does not block a night a booking took', { listingId, nights });
  }
}
