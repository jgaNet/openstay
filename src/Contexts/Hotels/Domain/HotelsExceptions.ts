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

/** A search of room types names a city, and a number of guests that is a whole number, 1 or more, when it names one. */
export class InvalidRoomTypeSearch extends Exception {
  constructor(field: string, value: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidRoomTypeSearch',
      message: 'A search names a city, and guests as a whole number, 1 or more',
      context: { field, value },
    });
  }
}
