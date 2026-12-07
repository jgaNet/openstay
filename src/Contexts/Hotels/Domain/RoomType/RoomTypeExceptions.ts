import { Exception } from '@Architecture/Domain';

/** A room type's name is 1 to 100 characters, and not only spaces: it is each unit listing's title. */
export class InvalidRoomTypeName extends Exception {
  constructor(name: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidRoomTypeName',
      message: 'A room type’s name is 1 to 100 characters, and not only spaces',
      context: { name },
    });
  }
}

/** A room type's description is 0 to 5,000 characters. */
export class InvalidRoomTypeDescription extends Exception {
  constructor(length: number) {
    super({
      service: 'Hotels',
      type: 'InvalidRoomTypeDescription',
      message: 'A room type’s description is 0 to 5,000 characters',
      context: { length },
    });
  }
}

/** A room type takes 1 to 16 guests, a whole number, as a listing does. */
export class InvalidRoomTypeCapacity extends Exception {
  constructor(capacity: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidRoomTypeCapacity',
      message: 'A room type takes 1 to 16 guests',
      context: { capacity },
    });
  }
}

/** A room type's nightly price is a whole number of the currency's minor unit, 100 or more, as a listing's is. */
export class InvalidRoomTypePrice extends Exception {
  constructor(nightlyPrice: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidRoomTypePrice',
      message: 'A nightly price is a whole number of the currency’s minor unit, 100 or more',
      context: { nightlyPrice },
    });
  }
}

/** Units are added 1 to 50 at a time. */
export class InvalidUnitCount extends Exception {
  constructor(count: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidUnitCount',
      message: 'Units are added, or blocked, 1 to 50 at a time',
      context: { count },
    });
  }
}

/** A room type has 200 units at most. */
export class TooManyUnits extends Exception {
  constructor(units: number) {
    super({
      service: 'Hotels',
      type: 'TooManyUnits',
      message: 'A room type has 200 units at most',
      context: { units },
    });
  }
}

/** A listing attached as a unit is one of the establishment's organisation. */
export class ListingNotInOrganisation extends Exception {
  constructor(listingId: string) {
    super({
      service: 'Hotels',
      type: 'ListingNotInOrganisation',
      message: 'The listing is not one of the establishment’s organisation',
      context: { listingId },
    });
  }
}

/** A listing is a unit of one room type at most. */
export class ListingAlreadyAUnit extends Exception {
  constructor(listingId: string) {
    super({
      service: 'Hotels',
      type: 'ListingAlreadyAUnit',
      message: 'The listing already is a unit of a room type',
      context: { listingId },
    });
  }
}

/** An archived listing changes no more: it is not attached as a unit. */
export class ListingArchived extends Exception {
  constructor(listingId: string) {
    super({
      service: 'Hotels',
      type: 'ListingArchived',
      message: 'An archived listing is not attached as a unit',
      context: { listingId },
    });
  }
}

/** A unit detached is one of the room type's. */
export class NotAUnitOfTheType extends Exception {
  constructor(listingId: string) {
    super({
      service: 'Hotels',
      type: 'NotAUnitOfTheType',
      message: 'The listing is not a unit of this room type',
      context: { listingId },
    });
  }
}

/** The language a room type is written in is a tag: two or three letters, optionally a dash and a two-letter region (`fr`, `en-GB`). */
export class InvalidRoomTypeLanguage extends Exception {
  constructor(language: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidRoomTypeLanguage',
      message: 'A room type’s language is a tag such as fr, en or en-GB',
      context: { language },
    });
  }
}
