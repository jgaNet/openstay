import { Exception } from '@Architecture/Domain';

/** The refusals of the Pricing context: one class per rule, so that a client can act on each differently. */
export class NotYourListing extends Exception {
  constructor() {
    super({ service: 'Pricing', type: 'NotYourListing', message: 'Only the host of a listing changes it' });
  }
}

export class ListingIsArchived extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'ListingIsArchived',
      message: 'The listing is archived and changes no more',
    });
  }
}

/** A listing hosted for free asks no price (the free-hosting storm): none of its prices is set while it is free. */
export class ListingIsFree extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'ListingIsFree',
      message: 'The listing is hosted for free: no price is set on it while it is',
    });
  }
}

export class NoListingNamed extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'NoListingNamed',
      message: 'A change to several listings names at least one listing',
    });
  }
}

export class InvalidNightRange extends Exception {
  constructor(from: unknown, to: unknown) {
    super({
      service: 'Pricing',
      type: 'InvalidNightRange',
      message: 'A range of nights is from a day to a later one, 1 to 365 nights',
      context: { from, to },
    });
  }
}

export class InvalidSeasonalNightlyPrice extends Exception {
  constructor(nightlyPrice: unknown) {
    super({
      service: 'Pricing',
      type: 'InvalidSeasonalNightlyPrice',
      message: 'A seasonal nightly price is a whole number of cents, at least 100',
      context: { nightlyPrice },
    });
  }
}

export class InvalidDiscountPercent extends Exception {
  constructor(which: 'weeklyPercent' | 'monthlyPercent', value: unknown) {
    super({
      service: 'Pricing',
      type: 'InvalidDiscountPercent',
      message: 'A discount is a whole percentage from 0 to 50',
      context: { [which]: value },
    });
  }
}

export class InvalidExtraGuestsFrom extends Exception {
  constructor(fromGuests: unknown) {
    super({
      service: 'Pricing',
      type: 'InvalidExtraGuestsFrom',
      message: 'The guests a listing includes are a whole number, from 1 to 20',
      context: { fromGuests },
    });
  }
}

export class InvalidExtraGuestFee extends Exception {
  constructor(perGuestPerNight: unknown) {
    super({
      service: 'Pricing',
      type: 'InvalidExtraGuestFee',
      message: 'An extra guest fee is a whole number of cents, 0 or more, per guest and per night',
      context: { perGuestPerNight },
    });
  }
}

export class InvalidLastMinuteDays extends Exception {
  constructor(withinDays: unknown) {
    super({
      service: 'Pricing',
      type: 'InvalidLastMinuteDays',
      message: 'A last-minute discount applies to the stays that start within 1 to 30 days, a whole number of days',
      context: { withinDays },
    });
  }
}

export class InvalidLastMinutePercent extends Exception {
  constructor(percent: unknown) {
    super({
      service: 'Pricing',
      type: 'InvalidLastMinutePercent',
      message: 'A last-minute discount is a whole percentage from 0 to 50',
      context: { percent },
    });
  }
}

export class NoNightPriced extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'NoNightPriced',
      message: 'A change to the nightly prices names at least one night',
    });
  }
}

export class TooManyNightsPriced extends Exception {
  constructor(nights: number) {
    super({
      service: 'Pricing',
      type: 'TooManyNightsPriced',
      message: 'A change to the nightly prices names at most 366 nights',
      context: { nights },
    });
  }
}

export class InvalidNight extends Exception {
  constructor(date: unknown) {
    super({
      service: 'Pricing',
      type: 'InvalidNight',
      message: 'A night is a day written YYYY-MM-DD',
      context: { date },
    });
  }
}

export class NightPricedTwice extends Exception {
  constructor(date: string) {
    super({
      service: 'Pricing',
      type: 'NightPricedTwice',
      message: 'A night is given once in a change to the nightly prices',
      context: { date },
    });
  }
}

export class NightInThePast extends Exception {
  constructor(date: string) {
    super({
      service: 'Pricing',
      type: 'NightInThePast',
      message: 'A night that is past cannot be priced',
      context: { date },
    });
  }
}

export class ListingsInSeveralCurrencies extends Exception {
  constructor(currencies: string[]) {
    super({
      service: 'Pricing',
      type: 'ListingsInSeveralCurrencies',
      message: 'A season is set on several listings at once only when they share one currency',
      context: { currencies },
    });
  }
}
