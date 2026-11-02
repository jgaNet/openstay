import { Exception } from '@Architecture/Domain';

const SERVICE = 'Payments';

/** A booking that is paid is paid once: there is nothing to pay again. */
export class BookingAlreadyPaid extends Exception {
  constructor({ bookingId }: { bookingId: string }) {
    super({
      service: SERVICE,
      type: 'BookingAlreadyPaid',
      message: 'This booking is already paid',
      context: { bookingId },
    });
  }
}

/** A payment can only be started while it is due. */
export class PaymentNotDue extends Exception {
  constructor({ bookingId }: { bookingId: string }) {
    super({
      service: SERVICE,
      type: 'PaymentNotDue',
      message: 'This booking has no payment due',
      context: { bookingId },
    });
  }
}

/** A payment the host declared paid is not paid through the provider: there is nothing for the traveller to pay. */
export class PaymentDeclaredDirectly extends Exception {
  constructor({ bookingId }: { bookingId: string }) {
    super({
      service: SERVICE,
      type: 'PaymentDeclaredDirectly',
      message: 'The host declared this booking paid directly: it is not paid through the provider',
      context: { bookingId },
    });
  }
}

/** A booking that lapsed is not paid any more: the nights are free again, and a payment would be refunded. */
export class BookingLapsed extends Exception {
  constructor({ bookingId }: { bookingId: string }) {
    super({
      service: SERVICE,
      type: 'BookingLapsed',
      message: 'This booking lapsed: its payment was not made by its deadline',
      context: { bookingId },
    });
  }
}

/** A refund gives back at least one cent. */
export class RefundAmountTooSmall extends Exception {
  constructor({ bookingId }: { bookingId: string }) {
    super({
      service: SERVICE,
      type: 'RefundAmountTooSmall',
      message: 'A refund gives back at least one cent',
      context: { bookingId },
    });
  }
}

/** A refund says why, in 1 to 200 characters. */
export class RefundReasonInvalid extends Exception {
  constructor({ bookingId }: { bookingId: string }) {
    super({
      service: SERVICE,
      type: 'RefundReasonInvalid',
      message: 'A refund needs a reason of 1 to 200 characters',
      context: { bookingId },
    });
  }
}

/** Only what was paid is refunded: the booking's payment must be paid. */
export class BookingNotPaid extends Exception {
  constructor({ bookingId }: { bookingId: string }) {
    super({
      service: SERVICE,
      type: 'BookingNotPaid',
      message: 'Only a paid booking is refunded',
      context: { bookingId },
    });
  }
}

/** All the refunds of a booking together never exceed what was paid: this one would. */
export class RefundExceedsPaid extends Exception {
  constructor({ bookingId, amount, available }: { bookingId: string; amount: number; available: number }) {
    super({
      service: SERVICE,
      type: 'RefundExceedsPaid',
      message: 'The refunds of this booking would give back more than was paid',
      context: { bookingId, amount, available },
    });
  }
}

/** Only the host of the listing, or a manager of its organisation, refunds a booking. */
export class NotTheHostOfBooking extends Exception {
  constructor({ bookingId }: { bookingId: string }) {
    super({
      service: SERVICE,
      type: 'NotTheHostOfBooking',
      message: 'Only the host of the listing, or a manager of its organisation, refunds a booking',
      context: { bookingId },
    });
  }
}
