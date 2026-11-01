import { Exception } from '@Architecture/Domain';

const SERVICE = 'Booking';

/** A night is a real calendar day written as YYYY-MM-DD. */
export class NightDateInvalid extends Exception {
  constructor({ date }: { date: string }) {
    super({
      service: SERVICE,
      type: 'NightDateInvalid',
      message: 'A night is a real calendar day written as YYYY-MM-DD',
      context: { date },
    });
  }
}

/** Only a host reads a dashboard of listings. */
export class NotAHost extends Exception {
  constructor() {
    super({ service: SERVICE, type: 'NotAHost', message: 'Only a host reads the dashboard of their listings' });
  }
}

/** A range of nights has at least one night: its end is after its start. */
export class RangeHasNoNight extends Exception {
  constructor({ from, to }: { from: string; to: string }) {
    super({
      service: SERVICE,
      type: 'RangeHasNoNight',
      message: 'A range has at least one night: its end is after its start',
      context: { from, to },
    });
  }
}

/** A range of nights has at most 365 nights. */
export class RangeTooLong extends Exception {
  constructor({ nights }: { nights: number }) {
    super({
      service: SERVICE,
      type: 'RangeTooLong',
      message: 'A range has at most 365 nights',
      context: { nights },
    });
  }
}

/** Only the host of a listing blocks or frees its nights. */
export class NotTheHost extends Exception {
  constructor({ listingId }: { listingId: string }) {
    super({
      service: SERVICE,
      type: 'NotTheHost',
      message: 'Only the host of a listing blocks or frees its nights',
      context: { listingId },
    });
  }
}

/** A night the host blocked cannot be booked. */
export class NightBlocked extends Exception {
  constructor({ night }: { night: string }) {
    super({
      service: SERVICE,
      type: 'NightBlocked',
      message: 'A night the host blocked cannot be booked',
      context: { night },
    });
  }
}

/** A night a booking already took cannot be booked again. */
export class NightTaken extends Exception {
  constructor({ night }: { night: string }) {
    super({
      service: SERVICE,
      type: 'NightTaken',
      message: 'A night already booked cannot be booked again',
      context: { night },
    });
  }
}

/** A night a booking took cannot be blocked by its host. */
export class NightIsBooked extends Exception {
  constructor({ night }: { night: string }) {
    super({
      service: SERVICE,
      type: 'NightIsBooked',
      message: 'A night already booked cannot be blocked',
      context: { night },
    });
  }
}

/** A change of several listings names at least one of them. */
export class NoListingNamed extends Exception {
  constructor() {
    super({
      service: SERVICE,
      type: 'NoListingNamed',
      message: 'A change of several listings names at least one listing',
    });
  }
}
