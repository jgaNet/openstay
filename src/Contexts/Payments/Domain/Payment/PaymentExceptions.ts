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

/** A test host's listing is never paid by card (ADR 212): its host declares it paid directly, and the stay goes on. */
export class PaymentOfATestListing extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'PaymentOfATestListing',
      message: 'A test listing is not paid by card: its host declares the booking paid directly',
    });
  }
}

/** The host declared the booking paid directly: the provider is not asked for a payment of it, and it is not paid through Akoste (ADR 40). */
export class PaymentDeclaredDirectly extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'PaymentDeclaredDirectly',
      message: 'The host declared this booking paid directly, so it is not paid through Akoste',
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

/**
 * A host refunds a booking whose payout was opened already (ADR 140): the refund would be made with money the host was paid, from the
 * platform's balance. What went wrong with a stay is a claim, which holds the payout (ADR 118).
 */
export class RefundAfterPayout extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'RefundAfterPayout',
      message: 'This booking was paid out to the host already, and is no longer refunded by the host',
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

/** A proof of transfer is named with a text of 1 to 255 characters (feature 73). */
export class InvalidTransferProofName extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Payments',
      type: 'InvalidTransferProofName',
      message: 'A proof of transfer is named with a text of 1 to 255 characters',
      context: { length },
    });
  }
}

/** A proof of transfer is a file of 1 byte to 5 MB (5,242,880 bytes) (feature 73). */
export class InvalidTransferProofSize extends Exception {
  constructor(size: number) {
    super({
      service: 'Payments',
      type: 'InvalidTransferProofSize',
      message: 'A proof of transfer is a file of 1 byte to 5 MB (5,242,880 bytes)',
      context: { size },
    });
  }
}

/** A proof of transfer is a PDF, a JPEG or a PNG, as its first bytes say, whatever its name (feature 73). */
export class UnsupportedTransferProofType extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'UnsupportedTransferProofType',
      message: 'A proof of transfer is a PDF, a JPEG or a PNG',
    });
  }
}

/** A booking takes one proof of transfer: a second one is refused (feature 73). */
export class TransferProofAlreadySent extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'TransferProofAlreadySent',
      message: 'A proof of transfer was already sent for this booking',
    });
  }
}

/** Only a transfer whose proof waits for the host side (proof-sent or unconfirmed) is confirmed or contested (feature 73). */
export class TransferNotAwaitingHost extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'TransferNotAwaitingHost',
      message: 'No proof of transfer waits for the host side on this booking',
    });
  }
}

/** A transfer is contested with a reason of 1 to 500 characters (feature 73). */
export class InvalidContestReason extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidContestReason',
      message: 'A transfer is contested with a reason of 1 to 500 characters',
    });
  }
}

/**
 * The booking's total changed and its payment has not followed it yet (ADR 156, amends ADR 141): the provider is not asked for the
 * old total. The payment follows the new one once Booking's move reaches it, in a moment, and is then paid at that total.
 */
export class PaymentTotalChanged extends Exception {
  constructor(total: number, amount: number) {
    super({
      service: 'Payments',
      type: 'PaymentTotalChanged',
      message: "The booking's total changed: its payment follows it in a moment, then ask again",
      context: { total, amount },
    });
  }
}

/** While the host side checks a proof of transfer, the booking is not paid through the provider (feature 73). */
export class PaymentTransferAwaitingHost extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'PaymentTransferAwaitingHost',
      message: 'A proof of transfer waits for the host side: the booking is not paid through the provider meanwhile',
    });
  }
}

/**
 * The direct transfer is offered on a listing an administrator verified and on no other: the booking's listing is not, so the payment
 * goes through the provider alone. The refusal says no more, so that a new host is not named a suspect (feature trusted-direct-transfer).
 */
export class DirectTransferNotOffered extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'DirectTransferNotOffered',
      message: 'The direct transfer is not offered on this listing: the payment goes through the provider',
    });
  }
}
