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

export class PaymentDeclaredDirectly extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'PaymentDeclaredDirectly',
      message: 'The host declared the booking paid directly: it takes no payment through OpenStay',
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

export class RefundNotPaid extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'RefundNotPaid',
      message: 'The booking is not paid, so there is nothing to refund',
    });
  }
}

export class InvalidRefund extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidRefund',
      message: 'A refund is a whole amount of at least one cent, with a reason of 1 to 200 characters',
    });
  }
}

export class RefundExceedsPaid extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'RefundExceedsPaid',
      message: 'The refunds of the booking would be more than what was paid',
    });
  }
}

export class InvalidProviderDispute extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidProviderDispute',
      message:
        'The provider gave a dispute that is not about a paid payment OpenStay holds, or has no amount it can keep',
    });
  }
}
