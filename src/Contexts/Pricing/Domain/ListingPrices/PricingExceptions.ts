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
