import type { Database } from '../database';
import { Currency, currencyOf } from '../listings/currencies';
import { inTransaction } from '../transactions';
import { isCardFee } from '../quotes/card-fees';
import type { QuoteLine } from '../quotes/quotes';

/** What a receipt is for: a payment that succeeded, or a refund that succeeded. */
export type ReceiptKind = 'payment' | 'refund';

/**
 * A receipt as its traveller reads it: its number (from 1, across OpenStay), its kind, the booking it is for, its amount in
 * cents (positive, for a refund too), when the success was settled, and the card fee in it (request 90): the card fee line's
 * amount for a payment of a booking that has the line, 0 otherwise, and always 0 for a refund.
 */
export interface ReceiptRead {
  number: number;
  kind: ReceiptKind;
  bookingId: string;
  amount: number;
  /** The currency of the amount: the payment's or the refund's, which is its booking's (request 87). */
  currency: Currency;
  at: string;
  cardFee: number;
}

/**
 * Issues the receipt of a success: the next number after every receipt so far, with `source` (the payment's or the refund's id)
 * kept once. The number is read and written in one transaction, which takes the database's write lock first, so receipts of
 * successes handled at the same moment, on any server, are numbered one after another, and a transaction that rolls back takes
 * its number with it: no gap, and no number given twice. Joins the transaction already open, if there is one.
 */
export async function issueReceipt(
  database: Database,
  receipt: { kind: ReceiptKind; source: string; bookingId: string; amount: number; currency: Currency; at: string },
): Promise<void> {
  await inTransaction(database, async () => {
    const last = (await database.prepare('SELECT COALESCE(MAX(number), 0) AS last FROM receipts').get()) as unknown as {
      last: number;
    };
    await database
      .prepare(
        'INSERT INTO receipts (number, kind, source, booking_id, amount, at, currency) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        last.last + 1,
        receipt.kind,
        receipt.source,
        receipt.bookingId,
        receipt.amount,
        receipt.at,
        receipt.currency,
      );
  });
}

/** The receipts of a traveller's bookings, the most recent first (the highest number first). */
export async function receiptsOf(database: Database, travellerId: string): Promise<ReceiptRead[]> {
  const rows = (await database
    .prepare(
      `SELECT r.number, r.kind, r.booking_id, r.amount, r.currency, r.at, b.lines
         FROM receipts r JOIN bookings b ON b.id = r.booking_id
        WHERE b.traveller_id = ?
        ORDER BY r.number DESC`,
    )
    .all(travellerId)) as unknown as {
    number: number;
    kind: ReceiptKind;
    booking_id: string;
    amount: number;
    currency: string;
    at: string;
    lines: string;
  }[];
  return rows.map(row => ({
    number: row.number,
    kind: row.kind,
    bookingId: row.booking_id,
    amount: row.amount,
    currency: currencyOf(row.currency),
    at: row.at,
    cardFee:
      row.kind === 'payment'
        ? (JSON.parse(row.lines) as QuoteLine[]).filter(isCardFee).reduce((sum, line) => sum + line.amount, 0)
        : 0,
  }));
}
