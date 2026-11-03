import { Exception } from '@Architecture/Domain';

export class InvalidExtraGuestFee extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'InvalidExtraGuestFee',
      message:
        'An extra guest fee has a number of guests the price includes, a whole number from 1 to 20, and a fee in whole cents per extra guest and night, 0 or more',
    });
  }
}

export class NotTheHost extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'NotTheHost',
      message: 'Only the host of a listing, or a manager of its organisation, prices it',
    });
  }
}

export class InvalidLastMinuteDiscount extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'InvalidLastMinuteDiscount',
      message:
        'A last-minute discount has a number of days, a whole number from 1 to 30, and a percentage, a whole number from 0 to 50',
    });
  }
}

export class InvalidNightlyPrices extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'InvalidNightlyPrices',
      message:
        'Nightly prices are 1 to 366 nights, each a date written YYYY-MM-DD with a price in whole cents of 100 or more',
    });
  }
}

export class NightGivenTwice extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'NightGivenTwice',
      message: 'A night is given its price once: the same date was given twice, so no night took its price',
    });
  }
}

export class NightInThePast extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'NightInThePast',
      message: 'A night before today cannot be priced, so no night took its price',
    });
  }
}
