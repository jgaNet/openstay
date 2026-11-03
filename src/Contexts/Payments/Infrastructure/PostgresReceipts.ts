import { IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Receipt } from '@Contexts/Payments/Domain/Receipt/Receipt';
import { IReceiptRepository } from '@Contexts/Payments/Domain/Receipt/Ports/IReceiptRepository';

/**
 * The receipts, one row each, and the counter their numbers come from (feature 46). `number` is unique: a number is given once, whatever
 * the code above it does. The counter is one row, `receipt_counter`, that the success's transaction increments; a rollback undoes the
 * increment, so a success that is refused takes no number and leaves no gap (the storm's "No gap?").
 */
export const RECEIPTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS receipt_counter (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    last_number INTEGER NOT NULL
  );
  INSERT INTO receipt_counter (id, last_number) VALUES (1, 0) ON CONFLICT (id) DO NOTHING;
  CREATE TABLE IF NOT EXISTS receipts (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    number INTEGER NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS receipts_by_traveller ON receipts (traveller_id, number);
`;

/** Stores the receipts. A receipt is inserted once and never changed. */
export class PostgresReceipts implements IReceiptRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', RECEIPTS_SCHEMA);
  }

  async save(receipt: Receipt): Promise<IResult<undefined>> {
    const s = receipt.toSnapshot();
    try {
      await this.database.run(
        'INSERT INTO receipts (id, number, kind, booking_id, traveller_id, amount, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        s.id,
        s.number,
        s.kind,
        s.bookingId,
        s.travellerId,
        s.amount,
        s.at,
      );
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
