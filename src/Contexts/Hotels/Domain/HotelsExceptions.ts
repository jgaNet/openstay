import { Exception } from '@Architecture/Domain';

/**
 * Only the owner of the establishment's organisation, or one of its managers, opens and changes an establishment and its room types;
 * a viewer reads, and anyone else neither (the hotels storm).
 */
export class NotAnEstablishmentManager extends Exception {
  constructor() {
    super({
      service: 'Hotels',
      type: 'NotAnEstablishmentManager',
      message: 'Only the owner or a manager of the organisation changes its establishments',
    });
  }
}

/** The owner of an establishment's organisation, a manager or a viewer reads what is not published; anyone else does not. */
export class NotAnEstablishmentMember extends Exception {
  constructor() {
    super({
      service: 'Hotels',
      type: 'NotAnEstablishmentMember',
      message: 'Only a member of the organisation reads this',
    });
  }
}

/** A range of nights is two days, YYYY-MM-DD, the first before the second, 366 nights at most. */
export class InvalidNights extends Exception {
  constructor(from: unknown, to: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidNights',
      message: 'The nights run from a day to a later one, YYYY-MM-DD, 366 nights at most',
      context: { from, to },
    });
  }
}

/** Fewer units of the type are free on every night asked for than the units asked for. */
export class NotEnoughFreeUnits extends Exception {
  constructor(asked: number, free: number) {
    super({
      service: 'Hotels',
      type: 'NotEnoughFreeUnits',
      message: 'Fewer units of the room type are free on every night than asked for',
      context: { asked, free },
    });
  }
}

/**
 * A search of room types names a city that is not blank, an area of the map, or both, and a number of guests that is a whole number,
 * 1 or more, when it names one.
 */
export class InvalidRoomTypeSearch extends Exception {
  constructor(field: string, value: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidRoomTypeSearch',
      message: 'A search names a city, an area of the map, or both, and guests as a whole number, 1 or more',
      context: { field, value },
    });
  }
}

/** An area of a search of room types has all four edges or none: a box with some of them and not all is refused. */
export class AreaEdgesPartial extends Exception {
  constructor(edges: unknown) {
    super({
      service: 'Hotels',
      type: 'AreaEdgesPartial',
      message: 'An area has all four edges, south, west, north and east, or none',
      context: { edges },
    });
  }
}

/** An edge of an area is a number of degrees: a latitude from -90 to 90, or a longitude from -180 to 180. */
export class InvalidCoordinate extends Exception {
  constructor(edge: 'south' | 'west' | 'north' | 'east', value: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidCoordinate',
      message: 'An edge of an area is a number of degrees: a latitude from -90 to 90, a longitude from -180 to 180',
      context: { [edge]: value },
    });
  }
}

/** The south of an area is not above its north. */
export class SouthAboveNorth extends Exception {
  constructor(south: number, north: number) {
    super({
      service: 'Hotels',
      type: 'SouthAboveNorth',
      message: 'The south of an area is not above its north',
      context: { south, north },
    });
  }
}

/** The west of an area is not east of its east: an area does not cross the antimeridian. */
export class WestEastOfEast extends Exception {
  constructor(west: number, east: number) {
    super({
      service: 'Hotels',
      type: 'WestEastOfEast',
      message: 'The west of an area is not east of its east',
      context: { west, east },
    });
  }
}
