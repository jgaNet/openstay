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
