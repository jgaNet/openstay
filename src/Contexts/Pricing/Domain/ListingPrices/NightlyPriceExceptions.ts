import { Exception } from '@Architecture/Domain';

const SERVICE = 'Pricing';

/** The request names from 1 to 366 nights; any other count is refused. */
export class NightlyPricesCountInvalid extends Exception {
  constructor({ count }: { count: number }) {
    super({
      service: SERVICE,
      type: 'NightlyPricesCountInvalid',
      message: 'Give from 1 to 366 nights, each with its nightly price',
      context: { count },
    });
  }
}

/** A night is a real day, written YYYY-MM-DD. */
export class NightlyPriceDateInvalid extends Exception {
  constructor({ date }: { date: unknown }) {
    super({
      service: SERVICE,
      type: 'NightlyPriceDateInvalid',
      message: 'A night is a real day, written YYYY-MM-DD',
      context: { date },
    });
  }
}

/** A night already past takes no price: today and the nights after it do. */
export class NightlyPriceInPast extends Exception {
  constructor({ date }: { date: string }) {
    super({
      service: SERVICE,
      type: 'NightlyPriceInPast',
      message: 'A night in the past takes no price; today and the nights after it do',
      context: { date },
    });
  }
}

/** A night is named once in a request; a repeated one would have two prices. */
export class NightlyPriceRepeated extends Exception {
  constructor({ date }: { date: string }) {
    super({
      service: SERVICE,
      type: 'NightlyPriceRepeated',
      message: 'A night is named once in a request',
      context: { date },
    });
  }
}

/** A nightly price is a whole number of cents, at least 100. */
export class NightlyPriceTooLow extends Exception {
  constructor({ date, nightlyPrice }: { date: string; nightlyPrice: unknown }) {
    super({
      service: SERVICE,
      type: 'NightlyPriceTooLow',
      message: 'A nightly price is a whole number of cents, at least 100',
      context: { date, nightlyPrice },
    });
  }
}

/** An archived listing takes no prices. */
export class ListingArchivedNoPrices extends Exception {
  constructor({ listingId }: { listingId: string }) {
    super({
      service: SERVICE,
      type: 'ListingArchivedNoPrices',
      message: 'An archived listing takes no prices',
      context: { listingId },
    });
  }
}
