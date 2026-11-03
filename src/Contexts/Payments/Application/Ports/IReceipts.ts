import { IResult } from '@Architecture/Domain';

import { Receipt } from '@Contexts/Payments/Domain/Receipt/Receipt';

/**
 * The receipts' writes, made in the transaction that stores the movement of money they are for (feature 46). The number is taken from
 * the counter that transaction holds: a rollback gives it back, so no number is skipped, and the counter's row lock orders the numbers
 * across the servers in the order their transactions reach it.
 */
export interface IReceipts {
  /** The next receipt number, taken in the current transaction (ADR 50). */
  nextNumber(): Promise<number>;
  /** Stores a new receipt. */
  save(receipt: Receipt): Promise<IResult<unknown>>;
}
