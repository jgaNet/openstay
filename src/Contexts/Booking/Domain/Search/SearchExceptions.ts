import { Exception } from '@Architecture/Domain';

const SERVICE = 'Booking';

/** A search names a city, or an area, or both: a city that is blank and no area is no place to search. */
export class PlaceMissing extends Exception {
  constructor() {
    super({ service: SERVICE, type: 'PlaceMissing', message: 'A search names a city or an area' });
  }
}

/** An area names all four edges of its box, or none of them. */
export class AreaEdgesIncomplete extends Exception {
  constructor() {
    super({
      service: SERVICE,
      type: 'AreaEdgesIncomplete',
      message: 'An area names all four edges of its box: a south, a west, a north and an east',
    });
  }
}

/** A coordinate of an area's edge is a number of degrees, not text. */
export class CoordinateNotANumber extends Exception {
  constructor({ edge, value }: { edge: string; value: string }) {
    super({
      service: SERVICE,
      type: 'CoordinateNotANumber',
      message: 'An edge of an area is a number of degrees',
      context: { edge, value },
    });
  }
}

/** A latitude edge is from -90 to 90 degrees, a longitude edge from -180 to 180. */
export class CoordinateOutOfRange extends Exception {
  constructor({ edge, degrees }: { edge: string; degrees: number }) {
    super({
      service: SERVICE,
      type: 'CoordinateOutOfRange',
      message: 'A latitude is from -90 to 90 degrees, a longitude from -180 to 180',
      context: { edge, degrees },
    });
  }
}

/** The south of an area is not above its north, and its west is not east of its east. */
export class AreaInverted extends Exception {
  constructor({ south, west, north, east }: { south: number; west: number; north: number; east: number }) {
    super({
      service: SERVICE,
      type: 'AreaInverted',
      message: 'The south of an area is not above its north, nor its west east of its east',
      context: { south, west, north, east },
    });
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
