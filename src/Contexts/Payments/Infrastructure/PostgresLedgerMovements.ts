import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { StatementRange } from '@Contexts/Payments/Domain/Statement/StatementRange';
import { Movement } from '@Contexts/Payments/Domain/Reconciliation/Reconciliation';
import { ILedgerMovements } from '@Contexts/Payments/Domain/Reconciliation/Ports/ILedgerMovements';
import { STATEMENT_LINES_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresStatementLedger';

type MovementRow = { type: string; booking_id: string; amount: number };

/**
 * The ledger's movements over a range, read from the statement lines: one per type and booking, summed. A booking is the provider's
 * reference of every movement OpenStay sends, so the booking is what a movement is matched by (docs/adr/0041).
 */
export class PostgresLedgerMovements implements ILedgerMovements {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', STATEMENT_LINES_SCHEMA);
  }

  async findMovements(range: StatementRange): Promise<Movement[]> {
    const rows = await this.database.all<MovementRow>(
      `SELECT type, booking_id, SUM(amount) AS amount FROM statement_lines
        WHERE at >= ? AND at < ?
        GROUP BY type, booking_id`,
      range.fromInstant,
      range.toInstant,
    );

    return rows.map(row => ({ type: row.type, reference: row.booking_id, amount: row.amount }));
  }
}
