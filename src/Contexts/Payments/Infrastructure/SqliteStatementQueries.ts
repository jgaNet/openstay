import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { StatementRange } from '@Contexts/Payments/Domain/Statement/StatementRange';
import { Statement, StatementLine, StatementLineType } from '@Contexts/Payments/Domain/Statement/StatementReadModels';
import { IStatementQueries } from '@Contexts/Payments/Domain/Statement/Ports/IStatementQueries';

import { STATEMENT_LINES_SCHEMA } from './SqliteStatementLedger';

type LineRow = { at: string; type: StatementLineType; booking_id: string; amount: number };

/** The host's statement, read from the ledger: the lines of the range in order, and the balance up to its end (ADR 39). */
export class SqliteStatementQueries implements IStatementQueries {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(STATEMENT_LINES_SCHEMA);
  }

  async findStatement(hostId: string, range: StatementRange): Promise<Statement> {
    const { connection } = this.database;
    const rows = connection
      .prepare(
        `SELECT at, type, booking_id, amount FROM statement_lines
          WHERE host_id = ? AND at >= ? AND at < ?
          ORDER BY at ASC, seq ASC`,
      )
      .all(hostId, range.fromInstant, range.toInstant) as LineRow[];
    const { balance } = connection
      .prepare('SELECT COALESCE(SUM(amount), 0) AS balance FROM statement_lines WHERE host_id = ? AND at < ?')
      .get(hostId, range.toInstant) as { balance: number };

    const lines: StatementLine[] = rows.map(row => ({
      at: row.at,
      type: row.type,
      bookingId: row.booking_id,
      amount: row.amount,
    }));
    return { lines, balance };
  }
}
