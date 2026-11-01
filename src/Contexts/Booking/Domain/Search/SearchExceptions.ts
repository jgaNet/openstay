import { Exception } from '@Architecture/Domain';

const SERVICE = 'Booking';

/** A search names a city, and a city is not blank. */
export class CityMissing extends Exception {
  constructor() {
    super({ service: SERVICE, type: 'CityMissing', message: 'A search names a city' });
  }
}

/** The dates of a stay are a check-in and a check-out, both given or neither. */
export class StayDatesIncomplete extends Exception {
  constructor() {
    super({
      service: SERVICE,
      type: 'StayDatesIncomplete',
      message: 'A stay has both a check-in and a check-out, or neither',
    });
  }
}

/** A date of a stay is a real calendar day written as YYYY-MM-DD. */
export class StayDateInvalid extends Exception {
  constructor({ date }: { date: string }) {
    super({
      service: SERVICE,
      type: 'StayDateInvalid',
      message: 'A date is a real calendar day written as YYYY-MM-DD',
      context: { date },
    });
  }
}

/** The check-out is after the check-in: a stay is at least one night. */
export class StayHasNoNight extends Exception {
  constructor({ checkIn, checkOut }: { checkIn: string; checkOut: string }) {
    super({
      service: SERVICE,
      type: 'StayHasNoNight',
      message: 'The check-out is after the check-in: a stay is at least one night',
      context: { checkIn, checkOut },
    });
  }
}

/** The number of guests is a whole number, at least 1. */
export class GuestsOutOfRange extends Exception {
  constructor({ guests }: { guests: number }) {
    super({
      service: SERVICE,
      type: 'GuestsOutOfRange',
      message: 'The number of guests is a whole number, at least 1',
      context: { guests },
    });
  }
}

/** A highest nightly price is a whole number of cents, from 0 up. */
export class MaxPriceInvalid extends Exception {
  constructor({ maxPrice }: { maxPrice: string }) {
    super({
      service: SERVICE,
      type: 'MaxPriceInvalid',
      message: 'A highest nightly price is a whole number of cents, from 0 up',
      context: { maxPrice },
    });
  }
}

/** A search names amenities of the list the application offers, separated by commas. */
export class AmenityFilterUnknown extends Exception {
  constructor({ amenity }: { amenity: string }) {
    super({
      service: SERVICE,
      type: 'AmenityFilterUnknown',
      message: 'A search names amenities of the list the application offers, separated by commas',
      context: { amenity },
    });
  }
}

/** Whether pets are asked for is `true` or `false`; absent, nothing is filtered. */
export class PetsFilterInvalid extends Exception {
  constructor({ pets }: { pets: string }) {
    super({
      service: SERVICE,
      type: 'PetsFilterInvalid',
      message: 'Pets is true, to keep the listings that allow pets, or false, or absent',
      context: { pets },
    });
  }
}
