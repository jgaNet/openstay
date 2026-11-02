/**
 * The next receipt number: 1, 2, 3 … across OpenStay, taken once per receipt. It is taken inside the transaction that records the
 * success it numbers, after that transaction's version check, so a rollback gives no number back and leaves no gap, and the lock it
 * takes holds until the commit, so two servers never take the same number.
 */
export interface IReceiptNumbers {
  next(): Promise<number>;
}
