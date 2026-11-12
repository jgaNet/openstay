import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { StatementRange } from '@Contexts/Payments/Domain/Statement/StatementRange';
import { Movement } from '@Contexts/Payments/Domain/Reconciliation/Reconciliation';
import { ILedgerMovements } from '@Contexts/Payments/Domain/Reconciliation/Ports/ILedgerMovements';
import { STATEMENT_LINES_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresStatementLedger';
import { DONATION_LINES_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresDonationLedger';

type MovementRow = { type: string; reference: string; amount: number };

/**
 * The ledger's movements over a range, read from the statement lines: one per type and reference, summed. A movement is matched by the
 * reference the provider was sent: the booking's, a weekly payout's own (docs/adr/0041, docs/adr/0049), or a donation's (feature 80).
 */
export class PostgresLedgerMovements implements ILedgerMovements {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', STATEMENT_LINES_SCHEMA);
    database.declare('payments', DONATION_LINES_SCHEMA);
  }

  async findMovements(range: StatementRange): Promise<Movement[]> {
    const rows = await this.database.all<MovementRow>(
      `SELECT type, reference, SUM(amount) AS amount FROM (
          SELECT type, COALESCE(reference, booking_id) AS reference, amount, at FROM statement_lines
          UNION ALL
          SELECT type, reference, amount, at FROM donation_lines
        ) lines
        WHERE at >= ? AND at < ?
        GROUP BY type, reference`,
      range.fromInstant,
      range.toInstant,
    );

    return rows.map(row => ({ type: row.type, reference: row.reference, amount: row.amount }));
  }
}
