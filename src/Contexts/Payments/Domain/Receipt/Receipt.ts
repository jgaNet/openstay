import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ReceiptIssuedEvent } from '@Contexts/Payments/Domain/Receipt/Events/ReceiptEvents';
import { InvalidReceipt } from '@Contexts/Payments/Domain/Receipt/ReceiptExceptions';

/** A payment the provider confirmed, or a refund it confirmed (feature 46). */
export type ReceiptKind = 'payment' | 'refund';

/**
 * The receipt of a movement of money the provider confirmed (feature 46). It is a fact that is never changed: it is issued once and
 * stored once. Its number is OpenStay's, taken from the counter in the transaction that stores the movement (ADR 50), and proposed to
 * the aggregate like any input: the aggregate refuses a number that is not a whole number from 1.
 */
export class Receipt extends AggregateRoot {
  readonly number: number;
  readonly kind: ReceiptKind;
  readonly bookingId: string;
  readonly payerId: string;
  readonly amount: number;
  readonly at: string;
  /** The provider's event that confirmed the movement: the key the receipt is kept by, so a word applied twice issues one receipt. */
  readonly providerEventId: string;

  private constructor(
    id: Id,
    state: {
      number: number;
      kind: ReceiptKind;
      bookingId: string;
      payerId: string;
      amount: number;
      at: string;
      providerEventId: string;
    },
  ) {
    super(id, 0);
    this.number = state.number;
    this.kind = state.kind;
    this.bookingId = state.bookingId;
    this.payerId = state.payerId;
    this.amount = state.amount;
    this.at = state.at;
    this.providerEventId = state.providerEventId;
  }

  /**
   * The receipt of a confirmed movement: its number, its kind, its booking and payer, the amount in cents (positive, for a refund too),
   * the time the provider gave it and the provider's event. Refuses what is not a whole number from 1, a kind that is neither payment
   * nor refund, an amount that is not a whole number of cents of at least one, or a missing reference. Records ReceiptIssued.
   */
  static issue({
    number,
    kind,
    bookingId,
    payerId,
    amount,
    at,
    providerEventId,
  }: {
    number: number;
    kind: ReceiptKind;
    bookingId: string;
    payerId: string;
    amount: number;
    at: string;
    providerEventId: string;
  }): IResult<Receipt> {
    const valid =
      Number.isInteger(number) &&
      number >= 1 &&
      (kind === 'payment' || kind === 'refund') &&
      bookingId.trim() !== '' &&
      payerId.trim() !== '' &&
      Number.isInteger(amount) &&
      amount >= 1 &&
      at.trim() !== '' &&
      providerEventId.trim() !== '';
    if (!valid) return Result.fail(new InvalidReceipt());

    const id = Id.generate();
    const receipt = new Receipt(id, { number, kind, bookingId, payerId, amount, at, providerEventId });
    receipt.record(ReceiptIssuedEvent.set({ receiptId: id.value, number, kind, bookingId, payerId, amount }));
    return Result.ok(receipt);
  }
}
