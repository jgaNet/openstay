import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ReceiptIssuedEvent } from '@Contexts/Payments/Domain/Receipt/Events/ReceiptEvents';
import { ReceiptAmountInvalid, ReceiptNumberInvalid } from '@Contexts/Payments/Domain/Receipt/ReceiptExceptions';

/** A receipt is for a payment the provider took, or a refund it gave back. */
export const ReceiptKind = { PAYMENT: 'payment', REFUND: 'refund' } as const;
export type ReceiptKind = (typeof ReceiptKind)[keyof typeof ReceiptKind];

/** What a receipt is issued with: its number, the provider's fact it is for, its kind, booking, traveller, amount in cents and moment. */
export interface ReceiptIssue {
  number: number;
  /** The provider's fact the receipt is for (`payment:<provider payment id>`, `refund:<provider refund id>`): a fact is numbered once. */
  fact: string;
  kind: ReceiptKind;
  bookingId: string;
  travellerId: string;
  amount: number;
  at: Date;
}

/** A receipt as it is stored: plain values. Receipts are written once and never change. */
export interface ReceiptSnapshot {
  id: string;
  number: number;
  fact: string;
  kind: ReceiptKind;
  bookingId: string;
  travellerId: string;
  amount: number;
  at: string;
}

/**
 * A receipt for one movement of a traveller's money that succeeded: a payment the provider took, or a refund it gave back. Its
 * number is taken from the sequence by the transaction that records the success, so the numbers run from 1 with no gap and none
 * given twice: the counter is taken inside the transaction that records the success, after its version check, so a rollback takes
 * nothing. The aggregate validates the number and the amount it is given, and records `ReceiptIssued`.
 */
export class Receipt extends AggregateRoot {
  readonly #number: number;
  readonly #fact: string;
  readonly #kind: ReceiptKind;
  readonly #bookingId: string;
  readonly #travellerId: string;
  readonly #amount: number;
  readonly #at: string;

  private constructor(fields: ReceiptSnapshot) {
    super(new Id(fields.id), 0);
    this.#number = fields.number;
    this.#fact = fields.fact;
    this.#kind = fields.kind;
    this.#bookingId = fields.bookingId;
    this.#travellerId = fields.travellerId;
    this.#amount = fields.amount;
    this.#at = fields.at;
  }

  /** Issues the receipt for a fact, with the number it was given. Refuses a number that is not from 1 up, or an amount under one cent. */
  static issue({ number, fact, kind, bookingId, travellerId, amount, at }: ReceiptIssue): IResult<Receipt> {
    if (!Number.isInteger(number) || number < 1) return Result.fail(new ReceiptNumberInvalid({ number }));
    if (!Number.isInteger(amount) || amount < 1) return Result.fail(new ReceiptAmountInvalid({ bookingId }));

    const receipt = new Receipt({
      id: Id.generate().value,
      number,
      fact,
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
        travellerId,
        amount,
        at: receipt.#at,
      }),
    );
    return Result.ok(receipt);
  }

  toSnapshot(): ReceiptSnapshot {
    return {
      id: this._id.value,
      number: this.#number,
      fact: this.#fact,
      kind: this.#kind,
      bookingId: this.#bookingId,
      travellerId: this.#travellerId,
      amount: this.#amount,
      at: this.#at,
    };
  }
}
