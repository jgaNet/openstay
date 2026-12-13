import { Exception } from '@Architecture/Domain';

/** The rates are given with the euro as their base, and nothing else is. */
export class RatesBaseNotEuro extends Exception {
  constructor() {
    super({
      service: 'Pricing',
      type: 'RatesBaseNotEuro',
      message: 'The base of the exchange rates is the euro, EUR',
    });
  }
}

/** A rate is given for GBP, CHF or JPY only: the euro's is always 1, and no other currency is priced in Port Ouvert. */
export class RateForAnotherCurrency extends Exception {
  constructor(currency: string) {
    super({
      service: 'Pricing',
      type: 'RateForAnotherCurrency',
      message: 'A rate is given for GBP, CHF or JPY only',
      context: { currency },
    });
  }
}

/** A rate is a number above 0 with at most six decimals. */
export class InvalidRate extends Exception {
  constructor(currency: string) {
    super({
      service: 'Pricing',
      type: 'InvalidRate',
      message: 'A rate is a number above 0 with at most 6 decimals',
      context: { currency },
    });
  }
}
