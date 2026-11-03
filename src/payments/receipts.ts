import { Account } from '../accounts/accounts';
import { Database } from '../database';

/** What a receipt is for: a payment that succeeded, or a refund that did. */
export type ReceiptKind = 'payment' | 'refund';

/**
 * A receipt as a traveller lists it: its number, its kind, the booking, the amount in cents (positive, for a refund too), and when
 * the provider said the movement succeeded, as an ISO time.
 */
export interface Receipt {
  number: number;
  kind: ReceiptKind;
  bookingId: string;
  amount: number;
  at: string;
}

/**
 * Keeps the receipt of a success the provider reported: the next number, from 1 across all of OpenStay, for a payment or a refund
 * of `amount` cents on `bookingId`, at `at`. `reference` is the provider's id of the payment or refund, so a success that is
 * reported twice, or by a webhook and then by an answer to OpenStay's own request, has one receipt. A success of no money (an
 * amount of 0) gets none, as it moved none.
 *
 * The number is the highest kept plus one, taken under the write lock, and it is kept in the same transaction as the success
 * it is for: no number is given twice, and a transaction that fails takes its number with it, so none is left out. Must be called
 * inside a write transaction, which holds that lock.
 */
export async function issueReceipt(
  database: Database,
  kind: ReceiptKind,
  reference: string,
  bookingId: string,
  amount: number,
  at: string,
): Promise<void> {
  if (!database.inTransaction()) {
    throw new Error('a receipt is issued inside the write transaction of the success it is for');
  }
  if (amount <= 0) {
    return;
  }
  const { next } = (await database.get<{ next: number }>('SELECT COALESCE(MAX(number), 0) + 1 AS next FROM receipts'))!;
  await database.run(
    `INSERT INTO receipts (number, kind, reference, booking_id, amount, at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (kind, reference) DO NOTHING`,
    [next, kind, reference, bookingId, amount, at],
  );
}

/** The receipts a traveller has, over all of their bookings: the most recent first, by number. Anyone else gets none. */
export class Receipts {
  constructor(private readonly database: Database) {}

  async listMine(actor: Account): Promise<Receipt[]> {
    const rows = await this.database.all<{
      number: number;
      kind: ReceiptKind;
      booking_id: string;
      amount: number;
      at: string;
    }>(
      `SELECT r.number, r.kind, r.booking_id, r.amount, r.at
         FROM receipts AS r JOIN bookings AS b ON b.id = r.booking_id
        WHERE b.traveller_id = ?
        ORDER BY r.number DESC`,
      [actor.id],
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
