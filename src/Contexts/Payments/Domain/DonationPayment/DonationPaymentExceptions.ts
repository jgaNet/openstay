import { Exception } from '@Architecture/Domain';

/** A donation is a whole number of cents, above zero. */
export class InvalidDonationAmount extends Exception {
  constructor(amount: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidDonationAmount',
      message: 'A donation is for a whole number of cents, above zero',
      context: { amount: String(amount) },
    });
  }
}

/** The provider's answer to a donation's payment does not match the donation: it is refused, and nothing is moved. */
export class InvalidProviderDonationPayment extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidProviderDonationPayment',
      message: 'The provider answered a donation payment that does not match the donation',
    });
  }
}
