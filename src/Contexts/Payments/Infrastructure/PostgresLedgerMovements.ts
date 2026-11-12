import { PAYMENTS_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresPayments';
import { PAYOUTS_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresPayouts';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { StatementRange } from '@Contexts/Payments/Domain/Statement/StatementRange';
import { Movement } from '@Contexts/Payments/Domain/Reconciliation/Reconciliation';
import { ILedgerMovements } from '@Contexts/Payments/Domain/Reconciliation/Ports/ILedgerMovements';
import { STATEMENT_LINES_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresStatementLedger';
import { DONATION_LINES_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresDonationLedger';

type MovementRow = { type: string; reference: string; currency: string; amount: number };

/**
 * The ledger's movements over a range, read from the statement lines: one per type and reference, summed. A movement is matched by the
 * reference the provider was sent: the booking's, a weekly payout's own (docs/adr/0041, docs/adr/0049), or a donation's (feature 80).
 */
export class PostgresLedgerMovements implements ILedgerMovements {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', STATEMENT_LINES_SCHEMA);
    database.declare('payments', DONATION_LINES_SCHEMA);
    // The currency of a line is its payment's or its payout's (ADR 86).
    database.declare('payments', PAYMENTS_SCHEMA);
    database.declare('payouts', PAYOUTS_SCHEMA);
  }

  async findMovements(range: StatementRange): Promise<Movement[]> {
    const rows = await this.database.all<MovementRow>(
      `SELECT type, reference, currency, SUM(amount) AS amount FROM (
          SELECT type, COALESCE(reference, booking_id) AS reference, amount, at,
                 COALESCE(
                   (SELECT p.currency FROM payments p WHERE p.booking_id = statement_lines.booking_id LIMIT 1),
                   (SELECT o.currency FROM payouts o WHERE o.reference = statement_lines.reference LIMIT 1),
                   'EUR'
                 ) AS currency
            FROM statement_lines
          UNION ALL
          SELECT type, reference, amount, at, 'EUR' AS currency FROM donation_lines
        ) lines
        WHERE at >= ? AND at < ?
        GROUP BY type, reference, currency`,
      range.fromInstant,
      range.toInstant,
    );

    return rows.map(row => ({ type: row.type, reference: row.reference, currency: row.currency, amount: row.amount }));
  }
}
