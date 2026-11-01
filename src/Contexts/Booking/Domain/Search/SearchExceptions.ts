import { Exception } from '@Architecture/Domain';

export class BlankCity extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'BlankCity', message: 'A search names a city, an area, or both' });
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

export class InvalidMaxPrice extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'InvalidMaxPrice',
      message: 'A highest nightly price is a whole number of cents, 0 or more',
    });
  }
}

export class InvalidPets extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'InvalidPets', message: 'Pets is true or false' });
  }
}

export class UnknownAmenity extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'UnknownAmenity',
      message: 'A search names only the amenities a listing can offer',
    });
  }
}

export class PartialArea extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'PartialArea',
      message: 'An area gives all four of its edges, south, west, north and east, or none',
    });
  }
}

export class InvalidLatitude extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'InvalidLatitude',
      message: 'A latitude of an area is a number of degrees from -90 to 90',
    });
  }
}

export class InvalidLongitude extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'InvalidLongitude',
      message: 'A longitude of an area is a number of degrees from -180 to 180',
    });
  }
}

export class SouthAboveNorth extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'SouthAboveNorth',
      message: 'The south edge of an area is not above its north edge',
    });
  }
}

export class WestEastOfEast extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'WestEastOfEast',
      message: 'The west edge of an area is not east of its east edge',
    });
  }
}
