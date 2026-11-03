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

/** The host declared the booking paid directly: the provider is not asked for a payment of it, and it is not paid through OpenStay (ADR 40). */
export class PaymentDeclaredDirectly extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'PaymentDeclaredDirectly',
      message: 'The host declared this booking paid directly, so it is not paid through OpenStay',
    });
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

/** Only a paid booking is refunded: its payment is paid, and nothing is paid yet (ADR 36). */
export class PaymentNotPaid extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'PaymentNotPaid', message: 'Only a paid booking can be refunded' });
  }
}

/** A refund is a whole number of cents, at least 1 (ADR 36). */
export class InvalidRefundAmount extends Exception {
  constructor(amount: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidRefundAmount',
      message: 'A refund is for a whole number of cents, at least 1',
      context: { amount: String(amount) },
    });
  }
}

/** A refund gives a reason of 1 to 200 characters (ADR 36). */
export class InvalidRefundReason extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidRefundReason',
      message: 'A refund gives a reason of 1 to 200 characters',
    });
  }
}

/** The refunds of a booking, together, would be more than was paid: what is left to refund is `refundable`, in cents (ADR 36). */
export class RefundExceedsPaid extends Exception {
  constructor(refundable: number) {
    super({
      service: 'Payments',
      type: 'RefundExceedsPaid',
      message: 'The refunds of this booking would be more than was paid',
      context: { refundable },
    });
  }
}

/** The provider's dispute is not one a payment can take: an id, an amount or an outcome it does not give, or a payment not paid (ADR 43). */
export class InvalidProviderDispute extends Exception {
  constructor(reason: string) {
    super({
      service: 'Payments',
      type: 'InvalidProviderDispute',
      message: 'The provider said a dispute this payment cannot take',
      context: { reason },
    });
  }
}
