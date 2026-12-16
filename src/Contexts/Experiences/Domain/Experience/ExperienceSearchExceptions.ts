import { Exception } from '@Architecture/Domain';

/** A search of experiences is around a point: a latitude from −90 to 90 and a longitude from −180 to 180, in degrees, both given. */
export class InvalidSearchPoint extends Exception {
  constructor(point: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidSearchPoint',
      message: 'A search is around a point: lat from -90 to 90 and lng from -180 to 180, in degrees',
      context: { point },
    });
  }
}

/** A search's radius is a number of kilometres above 0 and at most 100; left out, 25. */
export class InvalidRadius extends Exception {
  constructor(radiusKm: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidRadius',
      message: 'The radius is a number of kilometres above 0 and at most 100',
      context: { radiusKm },
    });
  }
}

/** A search names at most one category, of the closed list. */
export class InvalidSearchCategory extends Exception {
  constructor(category: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidSearchCategory',
      message:
        'The category is one of nature, culture, heritage, gastronomy, sport, relaxation, family, nightlife, workshops and shows-and-concerts',
      context: { category },
    });
  }
}

/** A page of a search has 1 to 50 experiences; left out, 20. */
export class InvalidLimit extends Exception {
  constructor(limit: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidLimit',
      message: 'The limit is a whole number from 1 to 50',
      context: { limit },
    });
  }
}

/** A cursor is one a previous page of the same search answered, as it was answered. */
export class InvalidCursor extends Exception {
  constructor(cursor: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidCursor',
      message: 'The cursor is the nextCursor a previous page answered',
      context: { cursor },
    });
  }
}
