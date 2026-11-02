import { Exception } from '@Architecture/Domain';

export class InvalidPayment extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidPayment',
      message: 'A payment is owed a whole, not negative, amount of cents by a booking and a traveller',
    });
  }
}

export class PaymentAlreadyPaid extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'PaymentAlreadyPaid', message: 'The booking is already paid' });
  }
}

export class PaymentAlreadyStarted extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'PaymentAlreadyStarted',
      message: 'A payment for the booking is already under way',
    });
  }
}

export class InvalidProviderPayment extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidProviderPayment',
      message: 'The provider gave a payment that is not the one OpenStay asked for, or has no fee it can keep',
    });
  }
}
