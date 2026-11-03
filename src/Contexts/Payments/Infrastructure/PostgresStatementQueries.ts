import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { StatementRange } from '@Contexts/Payments/Domain/Statement/StatementRange';
import { Statement, StatementLine, StatementLineType } from '@Contexts/Payments/Domain/Statement/StatementReadModels';
import { IStatementQueries } from '@Contexts/Payments/Domain/Statement/Ports/IStatementQueries';

import { STATEMENT_LINES_SCHEMA } from './PostgresStatementLedger';

type LineRow = { at: string; type: StatementLineType; booking_id: string; amount: number };

/** The host's statement, read from the ledger: the lines of the range in order, and the balance up to its end (ADR 39). */
export class PostgresStatementQueries implements IStatementQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', STATEMENT_LINES_SCHEMA);
  }

  async findStatement(hostId: string, range: StatementRange): Promise<Statement> {
    const rows = await this.database.all<LineRow>(
      `SELECT at, type, booking_id, amount FROM statement_lines
        WHERE host_id = ? AND at >= ? AND at < ?
        ORDER BY at COLLATE "C" ASC, seq ASC`,
      hostId,
      range.fromInstant,
      range.toInstant,
    );
    const balance =
      (
        await this.database.get<{ balance: number }>(
          'SELECT COALESCE(SUM(amount), 0) AS balance FROM statement_lines WHERE host_id = ? AND at < ?',
          hostId,
          range.toInstant,
        )
      )?.balance ?? 0;

    const lines: StatementLine[] = rows.map(row => ({
      at: row.at,
      type: row.type,
      bookingId: row.booking_id,
      amount: row.amount,
    }));
    return { lines, balance };
  }
}
