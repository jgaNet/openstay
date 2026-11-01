import { Exception } from '@Architecture/Domain';

const SERVICE = 'Listings';

/** A night is a day written YYYY-MM-DD, a real calendar day. */
export class NightDateInvalid extends Exception {
  constructor({ date }: { date: string }) {
    super({
      service: SERVICE,
      type: 'NightDateInvalid',
      message: 'A night is a day written YYYY-MM-DD',
      context: { date },
    });
  }
}

/** A range of nights has at least one night: its end is after its start. */
export class NightSpanEmpty extends Exception {
  constructor({ from, to }: { from: string; to: string }) {
    super({
      service: SERVICE,
      type: 'NightSpanEmpty',
      message: 'A range of nights ends after it starts: the last day is the night before the end',
      context: { from, to },
    });
  }
}

/** A range of nights is at most 365 nights long. */
export class NightSpanTooLong extends Exception {
  constructor({ nights }: { nights: number }) {
    super({
      service: SERVICE,
      type: 'NightSpanTooLong',
      message: 'A range of nights is at most 365 nights',
      context: { nights },
    });
  }
}

/** A seasonal price is a whole number of cents, at least 100 (one euro). */
export class SeasonalPriceInvalid extends Exception {
  constructor({ nightlyPrice }: { nightlyPrice: number }) {
    super({
      service: SERVICE,
      type: 'SeasonalPriceInvalid',
      message: 'A seasonal nightly price is a whole number of cents, at least 100',
      context: { nightlyPrice },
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
