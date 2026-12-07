import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IActingSessionQueries } from '@Contexts/Accounts/Domain/ActingSession/Ports/IActingSessionQueries';
import { ActingSessionView } from '@Contexts/Accounts/Domain/ActingSession/ActingSessionReadModels';

type ViewRow = {
  id: string;
  account_id: string;
  email: string | null;
  reason: string;
  started_at: string;
  ends_at: string;
};

/** The acting sessions' read models, read from the table PostgresActingSessions keeps, with the account's email beside them. */
export class PostgresActingSessionQueries implements IActingSessionQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async isOpen(sessionId: string, at: Date): Promise<boolean> {
    const row = await this.database.get<{ id: string }>(
      'SELECT id FROM acting_sessions WHERE id = ? AND ended_at IS NULL AND ends_at > ?',
      sessionId,
      at.toISOString(),
    );
    return Boolean(row);
  }

  async findOpenViewOf(administratorId: string, at: Date): Promise<ActingSessionView | null> {
    const row = await this.database.get<ViewRow>(
      `SELECT s.id, s.account_id, a.email, s.reason, s.started_at, s.ends_at
         FROM acting_sessions s LEFT JOIN accounts a ON a.id = s.account_id
        WHERE s.administrator_id = ? AND s.ended_at IS NULL AND s.ends_at > ?
        ORDER BY s.seq DESC LIMIT 1`,
      administratorId,
      at.toISOString(),
    );
    if (!row) return null;
    return {
      id: row.id,
      accountId: row.account_id,
      accountEmail: row.email,
      reason: row.reason,
      startedAt: row.started_at,
      endsAt: row.ends_at,
    };
  }
}
