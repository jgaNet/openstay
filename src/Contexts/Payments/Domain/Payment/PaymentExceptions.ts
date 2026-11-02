import { Exception } from '@Architecture/Domain';

/** What a booking owes is a whole number of cents, above zero. */
export class InvalidPaymentAmount extends Exception {
  constructor(amount: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidPaymentAmount',
      message: 'A payment is for a whole number of cents, above zero',
      context: { amount: String(amount) },
    });
  }
}

/** Only the traveller who made the booking pays for it. */
export class NotTheTraveller extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'NotTheTraveller',
      message: 'Only the traveller who made the booking pays for it',
    });
  }
}

/** No payment is due for the booking: it owes nothing yet, or it is not confirmed. */
export class PaymentNotDue extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'PaymentNotDue', message: 'No payment is due for this booking' });
  }
}

/** The booking's payment is paid already. */
export class PaymentAlreadyPaid extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'PaymentAlreadyPaid', message: 'This booking is paid already' });
  }
}

/** The booking lapsed: it can no longer be paid, and a payment that succeeds for it is refunded instead (ADR 34). */
export class PaymentBookingLapsed extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'PaymentBookingLapsed',
      message: 'This booking lapsed before it was paid, and cannot be paid now',
    });
  }
}

/** The provider's answer, or a webhook's, is not the refund this booking's payment asked for; it is refused and nothing changes. */
export class InvalidProviderRefund extends Exception {
  constructor(reason: string) {
    super({
      service: 'Payments',
      type: 'InvalidProviderRefund',
      message: 'The provider did not answer with the refund this payment asked for',
      context: { reason },
    });
  }
}

/** The provider's answer, or a webhook's, is not the payment this booking asked for; it is refused and nothing changes. */
export class InvalidProviderPayment extends Exception {
  constructor(reason: string) {
    super({
      service: 'Payments',
      type: 'InvalidProviderPayment',
      message: 'The provider did not answer with the payment this booking asked for',
      context: { reason },
    });
  }
}
