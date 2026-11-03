import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ReceiptIssuedEvent } from './ReceiptEvents';
import { InvalidReceipt } from './ReceiptExceptions';
import { ReceiptKind } from './ReceiptReadModels';

/** A receipt as it is stored. `at` is an ISO instant: when the provider made the movement. */
export interface ReceiptSnapshot {
  id: string;
  number: number;
  kind: ReceiptKind;
  bookingId: string;
  travellerId: string;
  amount: number;
  at: string;
}

/**
 * The receipt of a movement of a traveller's money that succeeded: a payment or a refund (feature 46). It is issued once, numbered by the
 * counter the success's transaction took the number from, and never changed, so it has no version and records one fact: its issue.
 * `amount` is in cents, above zero for a refund too: the refund's direction is its kind.
 */
export class Receipt extends AggregateRoot {
  readonly #number: number;
  readonly #kind: ReceiptKind;
  readonly #bookingId: string;
  readonly #travellerId: string;
  readonly #amount: number;
  readonly #at: string;

  private constructor(id: Id, fields: Omit<ReceiptSnapshot, 'id'>) {
    super(id);
    this.#number = fields.number;
    this.#kind = fields.kind;
    this.#bookingId = fields.bookingId;
    this.#travellerId = fields.travellerId;
    this.#amount = fields.amount;
    this.#at = fields.at;
  }

  /**
   * Issues the receipt of a success, with the number the counter gave it. The number, kind, amount and date are checked here, so a value
   * the provider or the counter gave that is not one is refused rather than stored. Records `ReceiptIssued`.
   */
  static issue({
    number,
    kind,
    bookingId,
    travellerId,
    amount,
    at = new Date(),
  }: {
    number: unknown;
    kind: unknown;
    bookingId: string;
    travellerId: string;
    amount: unknown;
    at?: Date;
  }): IResult<Receipt> {
    if (typeof number !== 'number' || !Number.isInteger(number) || number < 1) {
      return Result.fail(new InvalidReceipt('its number is a whole number from 1'));
    }
    if (kind !== 'payment' && kind !== 'refund') {
      return Result.fail(new InvalidReceipt('its kind is a payment or a refund'));
    }
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0) {
      return Result.fail(new InvalidReceipt('its amount is a whole number of cents above zero'));
    }
    if (Number.isNaN(at.getTime())) {
      return Result.fail(new InvalidReceipt('its date is a date'));
    }

    const receipt = new Receipt(Id.generate(), {
      number,
      kind,
      bookingId,
      travellerId,
      amount,
      at: at.toISOString(),
    });
    receipt.record(
      ReceiptIssuedEvent.set({
        receiptId: receipt._id.value,
        number,
        kind,
        bookingId,
        amount,
      }),
    );
    return Result.ok(receipt);
  }

  /** Rebuilds a receipt from storage. It records nothing: a stored receipt is not a new fact. */
  static fromSnapshot(snapshot: ReceiptSnapshot): Receipt {
    const { id, ...fields } = snapshot;
    return new Receipt(new Id(id), fields);
  }

  toSnapshot(): ReceiptSnapshot {
    return {
      id: this._id.value,
      number: this.#number,
      kind: this.#kind,
      bookingId: this.#bookingId,
      travellerId: this.#travellerId,
      amount: this.#amount,
      at: this.#at,
    };
  }
}
