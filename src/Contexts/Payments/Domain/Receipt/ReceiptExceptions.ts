import { Exception } from '@Architecture/Domain';

/** A receipt is a whole number from 1, a payment or a refund, for a whole number of cents above zero, at a date. */
export class InvalidReceipt extends Exception {
  constructor(reason: string) {
    super({
      service: 'Payments',
      type: 'InvalidReceipt',
      message: 'A receipt does not hold a number, a kind, an amount and a date that are valid',
      context: { reason },
    });
  }
}
