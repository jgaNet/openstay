import { Exception } from '@Architecture/Domain';

const SERVICE = 'Payments';

/** A receipt carries a number from the sequence: a whole number from 1 up. Anything else is a bug in the numbering, refused here. */
export class ReceiptNumberInvalid extends Exception {
  constructor({ number }: { number: number }) {
    super({
      service: SERVICE,
      type: 'ReceiptNumberInvalid',
      message: 'A receipt is numbered from 1 up',
      context: { number },
    });
  }
}

/** A receipt is for a movement of money: an amount of at least one cent. */
export class ReceiptAmountInvalid extends Exception {
  constructor({ bookingId }: { bookingId: string }) {
    super({
      service: SERVICE,
      type: 'ReceiptAmountInvalid',
      message: 'A receipt is for an amount of at least one cent',
      context: { bookingId },
    });
  }
}
