import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IStatementLedger, StatementLine } from '@Contexts/Payments/Application/Ports/IStatementLedger';

/** Writes a host's statement lines in the application's database, in the transaction of the reaction that writes them. */
export class PostgresStatementLedger implements IStatementLedger {
  constructor(private readonly db: PostgresDatabase) {}

  async record(line: StatementLine): Promise<void> {
    await this.db.writer.run(
      'INSERT INTO statement_lines (id, host_id, booking_id, type, amount, at) VALUES (?, ?, ?, ?, ?, ?)',
      line.id,
      line.hostId,
      line.bookingId,
      line.type,
      line.amount,
      line.at,
    );
  }
}
