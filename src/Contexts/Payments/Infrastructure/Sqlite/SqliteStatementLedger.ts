import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { IStatementLedger, StatementLine } from '@Contexts/Payments/Application/Ports/IStatementLedger';

/** Writes a host's statement lines in the application's database, in the transaction of the reaction that writes them. */
export class SqliteStatementLedger implements IStatementLedger {
  constructor(private readonly db: SqliteDatabase) {}

  async record(line: StatementLine): Promise<void> {
    this.db.writer
      .prepare('INSERT INTO statement_lines (id, host_id, booking_id, type, amount, at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(line.id, line.hostId, line.bookingId, line.type, line.amount, line.at);
  }
}
