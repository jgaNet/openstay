import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { ITouristTaxLedger, TouristTaxLine } from '@Contexts/Payments/Application/Ports/ITouristTaxLedger';

/** Writes the tourist tax ledger's lines in the application's database, in the transaction of the reaction that writes them. */
export class SqliteTouristTaxLedger implements ITouristTaxLedger {
  constructor(private readonly db: SqliteDatabase) {}

  async record(line: TouristTaxLine): Promise<void> {
    this.db.writer
      .prepare(
        'INSERT INTO tourist_tax_lines (id, host_id, booking_id, city, check_in, amount) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(line.id, line.hostId, line.bookingId, line.city, line.checkIn, line.amount);
  }
}
