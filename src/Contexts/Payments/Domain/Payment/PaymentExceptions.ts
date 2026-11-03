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

export class PaymentBookingLapsed extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'PaymentBookingLapsed',
      message: 'The booking lapsed: nobody paid it by its deadline, so it takes no payment now',
    });
  }
}

export class RefundNotOwed extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'RefundNotOwed', message: 'No refund is owed for this payment' });
  }
}

export class InvalidProviderRefund extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidProviderRefund',
      message: 'The provider gave a refund that is not the one OpenStay asked for',
    });
  }
}

export class PaymentBookingCancelled extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'PaymentBookingCancelled',
      message: 'The booking was cancelled, so it takes no payment now',
    });
  }
}
