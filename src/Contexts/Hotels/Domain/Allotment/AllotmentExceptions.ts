import { Exception } from '@Architecture/Domain';

/** A stay is allotted 1 to 10 rooms, a whole number. */
export class InvalidRoomCount extends Exception {
  constructor(rooms: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidRoomCount',
      message: 'A stay is allotted 1 to 10 rooms',
      context: { rooms },
    });
  }
}

/** The guests of a stay are a whole number, 1 or more, and at least one per room. */
export class InvalidGuests extends Exception {
  constructor(guests: unknown, rooms: number) {
    super({
      service: 'Hotels',
      type: 'InvalidGuests',
      message: 'The guests are a whole number, at least one per room',
      context: { guests, rooms },
    });
  }
}

/** The rooms allotted take every guest of the stay: no more guests than the rooms' capacity together. */
export class TooManyGuests extends Exception {
  constructor(guests: number, capacity: number) {
    super({
      service: 'Hotels',
      type: 'TooManyGuests',
      message: 'The rooms asked for do not take that many guests',
      context: { guests, capacity },
    });
  }
}

/** A stay is allotted from today on: its first night is not past. */
export class StayInThePast extends Exception {
  constructor(from: string) {
    super({
      service: 'Hotels',
      type: 'StayInThePast',
      message: 'A stay starts today or later',
      context: { from },
    });
  }
}
