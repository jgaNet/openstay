import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ITouristTaxLedger, TouristTaxLine } from '@Contexts/Payments/Application/Ports/ITouristTaxLedger';

/** Writes the tourist tax ledger's lines in the application's database, in the transaction of the reaction that writes them. */
export class PostgresTouristTaxLedger implements ITouristTaxLedger {
  constructor(private readonly db: PostgresDatabase) {}

  async record(line: TouristTaxLine): Promise<void> {
    await this.db.writer.run(
      'INSERT INTO tourist_tax_lines (id, host_id, booking_id, city, check_in, amount) VALUES (?, ?, ?, ?, ?, ?)',
      line.id,
      line.hostId,
      line.bookingId,
      line.city,
      line.checkIn,
      line.amount,
    );
  }
}
