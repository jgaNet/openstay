import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { ITouristTaxLedger, TouristTaxEntry } from '@Contexts/Payments/Application/Ports/ITouristTaxLedger';

/**
 * The tourist tax the paid bookings carry, one row per payment (ADR 42). `payment_id` is the key, so a payment has one row however
 * many times the provider says what it already knows. The index serves the host's question: a host's tax, by check-in.
 */
export const TOURIST_TAX_SCHEMA = `
  CREATE TABLE IF NOT EXISTS tourist_tax_collected (
    payment_id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL,
    host_id TEXT NOT NULL,
    city TEXT NOT NULL,
    check_in TEXT NOT NULL,
    tax INTEGER NOT NULL,
    refunded INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS tourist_tax_collected_by_host ON tourist_tax_collected (host_id, check_in);
`;

/**
 * Writes the tourist tax ledger on the connection of the transaction that confirmed the money (ADR 42, ADR 29). A collected payment
 * gets its row, or has its refunded part moved; a payment that was never collected has only its refunded part moved, which finds
 * no row and changes nothing.
 */
export class SqliteTouristTaxLedger implements ITouristTaxLedger {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(TOURIST_TAX_SCHEMA);
  }

  async record(entry: TouristTaxEntry): Promise<void> {
    const { connection } = this.database;
    if (entry.collected) {
      connection
        .prepare(
          `INSERT INTO tourist_tax_collected (payment_id, booking_id, host_id, city, check_in, tax, refunded)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (payment_id) DO UPDATE SET refunded = excluded.refunded`,
        )
        .run(entry.paymentId, entry.bookingId, entry.hostId, entry.city, entry.checkIn, entry.tax, entry.refunded);
      return;
    }
    connection
      .prepare('UPDATE tourist_tax_collected SET refunded = ? WHERE payment_id = ?')
      .run(entry.refunded, entry.paymentId);
  }
}
