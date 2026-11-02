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
