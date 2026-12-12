import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IClaimQueries } from '@Contexts/Support/Domain/Claim/Ports/IClaimQueries';
import { ClaimView } from '@Contexts/Support/Domain/Claim/ReadModels';

import { SUPPORT_SCHEMA } from './SupportSchema';
import { ClaimRow, snapshotOf } from './PostgresClaims';

/** What the readers of claims read, over the claims table (ADR 74). */
export class PostgresClaimQueries implements IClaimQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('support', SUPPORT_SCHEMA);
  }

  async findView(id: string): Promise<ClaimView | null> {
    const row = await this.database.get<ClaimRow>('SELECT * FROM claims WHERE id = ?', id);
    return row ? view(row) : null;
  }

  async listByBooking(bookingId: string): Promise<ClaimView[]> {
    const rows = await this.database.all<ClaimRow>(
      'SELECT * FROM claims WHERE booking_id = ? ORDER BY created_at, seq',
      bookingId,
    );
    return rows.map(view);
  }

  async countToDecide(): Promise<number> {
    const row = await this.database.get<{ n: string | number }>(
      "SELECT COUNT(*) AS n FROM claims WHERE status <> 'decided'",
    );
    return row ? Number(row.n) : 0;
  }

  async listToDecide(): Promise<ClaimView[]> {
    const rows = await this.database.all<ClaimRow>(
      "SELECT * FROM claims WHERE status <> 'decided' ORDER BY created_at, seq",
    );
    return rows.map(view);
  }
}

function view(row: ClaimRow): ClaimView {
  const s = snapshotOf(row);
  return {
    id: s.id,
    bookingId: s.bookingId,
    kind: s.kind ?? 'stay',
    openedBy: s.openedBy,
    amount: s.amount,
    description: s.description,
    createdAt: s.createdAt,
    answer: s.answer,
    status: row.status,
    decision: s.decision,
  };
}
