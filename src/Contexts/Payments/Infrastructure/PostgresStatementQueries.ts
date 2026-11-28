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

  async findStatement(hostId: string, range: StatementRange, currency: string): Promise<Statement> {
    // Only the lines of the currency asked are summed: two currencies are never added (ADR 86, ADR 88).
    const rows = await this.database.all<LineRow>(
      `SELECT at, type, booking_id, amount FROM statement_lines
        WHERE host_id = ? AND currency = ? AND at >= ? AND at < ?
        ORDER BY at COLLATE "C" ASC, seq ASC`,
      hostId,
      currency,
      range.fromInstant,
      range.toInstant,
    );
    const balance =
      (
        await this.database.get<{ balance: number }>(
          'SELECT COALESCE(SUM(amount), 0) AS balance FROM statement_lines WHERE host_id = ? AND currency = ? AND at < ?',
          hostId,
          currency,
          range.toInstant,
        )
      )?.balance ?? 0;

    const lines: StatementLine[] = rows.map(row => ({
      at: row.at,
      type: row.type,
      bookingId: row.booking_id,
      amount: row.amount,
    }));
    return { currency, lines, balance };
  }
}
