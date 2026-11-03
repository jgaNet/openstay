import type { Database } from '../database';

/** What a receipt is for: a payment that succeeded, or a refund that succeeded. */
export const RECEIPT_KINDS = ['payment', 'refund'] as const;
export type ReceiptKind = (typeof RECEIPT_KINDS)[number];

/**
 * A receipt for a movement of a traveller's money: its number, what it is for, the booking, the amount in cents (positive,
 * a refund too), and when it was made.
 */
export interface Receipt {
  readonly number: number;
  readonly kind: ReceiptKind;
  readonly bookingId: string;
  readonly amount: number;
  readonly at: string;
}

interface ReceiptRow {
  number: number;
  kind: ReceiptKind;
  booking_id: string;
  amount: number;
  at: string;
}

/**
 * Keeps the receipt of a success, numbered as the next after the highest kept. The number is read and written in one
 * statement, so no other receipt is numbered between them, and the write lock keeps every other server from doing so
 * too. A sequence is not used: a number it gave out would be lost to a transaction that is undone, and leave a gap.
 */
const ISSUE: Record<ReceiptKind, string> = {
  payment: `INSERT INTO receipts (number, kind, source_id, booking_id, amount, at)
    SELECT COALESCE((SELECT MAX(number) FROM receipts), 0) + 1, 'payment', payments.id, payments.booking_id, payments.amount, $1
    FROM payments WHERE payments.id = $2`,
  refund: `INSERT INTO receipts (number, kind, source_id, booking_id, amount, at)
    SELECT COALESCE((SELECT MAX(number) FROM receipts), 0) + 1, 'refund', refunds.id, refunds.booking_id, refunds.amount, $1
    FROM refunds WHERE refunds.id = $2`,
};

/**
 * Issues the receipt of the success of `sourceId`, a payment or a refund, at `at`. It is kept in the write transaction the
 * caller is in, so it is kept if and only if the success is: a success undone leaves no receipt and spends no number. The
 * caller issues it only for a success it has just made, so one success has one receipt.
 */
export async function issueReceipt(db: Database, kind: ReceiptKind, sourceId: string, at: string): Promise<void> {
  await db.run(ISSUE[kind], [at, sourceId]);
}

/** Reads the receipts OpenStay kept. */
export class ReceiptStore {
  constructor(private readonly db: Database) {}

  /** The receipts of the traveller `accountId`'s bookings, the most recent first: the highest number first. */
  async forTraveller(accountId: string): Promise<Receipt[]> {
    const rows = await this.db.all<ReceiptRow>(
      `SELECT receipts.number, receipts.kind, receipts.booking_id, receipts.amount, receipts.at
       FROM receipts JOIN bookings ON bookings.id = receipts.booking_id
       WHERE bookings.traveller_id = $1
       ORDER BY receipts.number DESC`,
      [accountId],
    );
    return rows.map(row => ({
      number: row.number,
      kind: row.kind,
      bookingId: row.booking_id,
      amount: row.amount,
      at: row.at,
    }));
  }
}
