import { Exception } from '@Architecture/Domain';

export class InvalidReceipt extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidReceipt',
      message:
        'A receipt has a number from 1, a kind of payment or refund, a booking, a payer, a whole amount of cents of at least one, a time and the provider event that made it',
    });
  }
}
