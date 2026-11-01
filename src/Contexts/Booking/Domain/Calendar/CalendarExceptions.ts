import { Exception } from '@Architecture/Domain';

export class InvalidNightDate extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'InvalidNightDate', message: 'A night is a real day, written YYYY-MM-DD' });
  }
}

export class NoNightInRange extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NoNightInRange',
      message: 'A range of nights has at least one night: the end is after the start',
    });
  }
}

export class TooManyNights extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'TooManyNights', message: 'A range of nights has at most 365 nights' });
  }
}

export class NotTheHostOfListing extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'NotTheHostOfListing', message: 'Only the host of a listing blocks its nights' });
  }
}

export class NightsTaken extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NightsTaken',
      message: 'One of the nights is no longer free: a booking holds it, or it is blocked',
    });
  }
}

export class NoListingNamed extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NoListingNamed',
      message: 'A change of several calendars names at least one listing',
    });
  }
}
