import { Exception } from '@Architecture/Domain';

export class BlankCity extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'BlankCity', message: 'A search names a city' });
  }
}

export class DatesNotPaired extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'DatesNotPaired',
      message: 'A stay has both a check-in and a check-out, or neither',
    });
  }
}

export class InvalidDate extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'InvalidDate', message: 'A date is a real day, written YYYY-MM-DD' });
  }
}

export class NoNight extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'NoNight',
      message: 'A stay has at least one night: the check-out is after the check-in',
    });
  }
}

export class InvalidGuests extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'InvalidGuests', message: 'A number of guests is a whole number, 1 or more' });
  }
}
