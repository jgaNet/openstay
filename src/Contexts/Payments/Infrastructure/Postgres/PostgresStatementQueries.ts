import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IStatementQueries } from '@Contexts/Payments/Application/Ports/IStatementQueries';
import { StatementLineType, StatementView } from '@Contexts/Payments/Application/ReadModel/StatementView';

type Row = { booking_id: string; type: StatementLineType; amount: number; at: string };

/** What Payments reads of a host's statement, from the reader connection: committed lines only. */
export class PostgresStatementQueries implements IStatementQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async ofHost(hostId: string, { from, to }: { from: string; to: string }): Promise<StatementView> {
    const rows = (await this.db.reader.all(
      `SELECT booking_id, type, amount, at FROM statement_lines
         WHERE host_id = ? AND substr(at, 1, 10) >= ? AND substr(at, 1, 10) < ?
         ORDER BY at ASC, seq ASC`,
      hostId,
      from,
      to,
    )) as Row[];
    const { balance } = (await this.db.reader.get(
      'SELECT COALESCE(SUM(amount), 0) AS balance FROM statement_lines WHERE host_id = ? AND substr(at, 1, 10) < ?',
      hostId,
      to,
    )) as { balance: number };

    return {
      lines: rows.map(row => ({
        at: row.at,
        type: row.type,
        bookingId: row.booking_id,
        amount: Number(row.amount),
      })),
      balance: Number(balance),
    };
  }
}
