/**
 * The next receipt number. It is taken in the transaction that records the success it numbers, after that success's version check
 * passed, so a rolled-back success takes no number and leaves no gap (the storm's hot spot "No gap?"). It is a counter the database
 * keeps, not a database sequence, which a rollback would leave with a gap.
 */
export interface IReceiptNumbers {
  take(): Promise<number>;
}
