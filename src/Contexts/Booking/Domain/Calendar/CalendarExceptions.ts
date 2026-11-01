import { Exception } from '@Architecture/Domain';

/** A night range is two days, from its first night to the night before its last: at least 1 night, at most 365. */
export class InvalidNightRange extends Exception {
  constructor(from: unknown, to: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidNightRange',
      message:
        'A range of nights runs from a day to a later one, at least 1 and at most 365 nights, written YYYY-MM-DD',
      context: { from, to },
    });
  }
}

/** Only the host of a listing blocks and frees its nights. */
export class NotTheListingHost extends Exception {
  constructor() {
    super({ service: 'Booking', type: 'NotTheListingHost', message: 'Only the host of a listing blocks its nights' });
  }
}
