import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { StatementRange } from '@Contexts/Payments/Domain/Statement/StatementRange';
import { Movement } from '@Contexts/Payments/Domain/Reconciliation/Reconciliation';
import { ILedgerMovements } from '@Contexts/Payments/Domain/Reconciliation/Ports/ILedgerMovements';
import { STATEMENT_LINES_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresStatementLedger';

type MovementRow = { type: string; reference: string; amount: number };

/**
 * The ledger's movements over a range, read from the statement lines: one per type and reference, summed. A movement is matched by the
 * reference the provider was sent: the booking's, or a weekly payout's own (docs/adr/0041, docs/adr/0049).
 */
export class PostgresLedgerMovements implements ILedgerMovements {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', STATEMENT_LINES_SCHEMA);
  }

  async findMovements(range: StatementRange): Promise<Movement[]> {
    const rows = await this.database.all<MovementRow>(
      `SELECT type, COALESCE(reference, booking_id) AS reference, SUM(amount) AS amount FROM statement_lines
        WHERE at >= ? AND at < ?
        GROUP BY type, COALESCE(reference, booking_id)`,
      range.fromInstant,
      range.toInstant,
    );

    return rows.map(row => ({ type: row.type, reference: row.reference, amount: row.amount }));
  }
}
