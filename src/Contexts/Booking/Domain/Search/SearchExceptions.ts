import { Exception } from '@Architecture/Domain';

/** The refusals of a search: one class per rule, so that a client can act on each differently. */
export class SearchNeedsCity extends Exception {
  constructor(city: unknown) {
    super({ service: 'Booking', type: 'SearchNeedsCity', message: 'A search names a city', context: { city } });
  }
}

export class DatesNotPaired extends Exception {
  constructor(checkIn: unknown, checkOut: unknown) {
    super({
      service: 'Booking',
      type: 'DatesNotPaired',
      message: 'A stay has both a check-in and a check-out, or neither',
      context: { checkIn, checkOut },
    });
  }
}

export class InvalidDate extends Exception {
  constructor(date: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidDate',
      message: 'A date is a day of the calendar, written YYYY-MM-DD',
      context: { date },
    });
  }
}

export class NoNight extends Exception {
  constructor(checkIn: unknown, checkOut: unknown) {
    super({
      service: 'Booking',
      type: 'NoNight',
      message: 'The check-out is after the check-in: a stay has at least one night',
      context: { checkIn, checkOut },
    });
  }
}

export class InvalidGuests extends Exception {
  constructor(guests: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidGuests',
      message: 'The number of guests is a whole number, 1 or more',
      context: { guests },
    });
  }
}

export class InvalidMaxPrice extends Exception {
  constructor(maxPrice: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidMaxPrice',
      message: 'The highest nightly price is a whole number of cents, 0 or more',
      context: { maxPrice },
    });
  }
}

export class UnknownFilterAmenity extends Exception {
  constructor(amenity: unknown) {
    super({
      service: 'Booking',
      type: 'UnknownFilterAmenity',
      message: 'A search names amenities from the list of amenities, separated by commas',
      context: { amenity },
    });
  }
}

export class InvalidPets extends Exception {
  constructor(pets: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidPets',
      message: 'The pets filter is true or false',
      context: { pets },
    });
  }
}
