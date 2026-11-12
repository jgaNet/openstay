import { Exception } from '@Architecture/Domain';

/** A month of the payment costs is a calendar month, written YYYY-MM (feature 83). */
export class InvalidPaymentCostsMonth extends Exception {
  constructor(month: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidPaymentCostsMonth',
      message: 'A month is a calendar month, written YYYY-MM',
      context: { month: String(month) },
    });
  }
}
