import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { IReconciliationQueries } from '@Contexts/Payments/Application/Ports/IReconciliationQueries';
import type { Movement } from '@Contexts/Payments/Domain/Reconciliation/Reconciliation';

type Row = { type: string; reference: string; amount: number };

/** What Payments reads of its ledger for a day, from the reader connection: the lines committed, summed by type and booking. */
export class SqliteReconciliationQueries implements IReconciliationQueries {
  constructor(private readonly db: SqliteDatabase) {}

  async movementsOn(day: string): Promise<Movement[]> {
    const rows = this.db.reader
      .prepare(
        `SELECT type, booking_id AS reference, SUM(amount) AS amount FROM statement_lines
         WHERE substr(at, 1, 10) = ?
         GROUP BY type, booking_id`,
      )
      .all(day) as Row[];
    return rows.map(row => ({ type: row.type, reference: row.reference, amount: Number(row.amount) }));
  }
}
