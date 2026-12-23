import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ActingSession, ActingSessionSnapshot } from '@Contexts/Accounts/Domain/ActingSession/ActingSession';
import { IActingSessions } from '@Contexts/Accounts/Application/Ports/IActingSessions';

/**
 * One row per acting session (ADR 125), ended ones kept with the time they were ended, which is what the transport reads a
 * session's token against at each request. The times are ISO instants in UTC, so that they compare as text; `seq` is the order
 * the sessions were started in.
 */
export const ACTING_SESSIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS acting_sessions (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    administrator_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    ended_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS acting_sessions_administrator ON acting_sessions (administrator_id);
`;

type Row = {
  id: string;
  administrator_id: string;
  account_id: string;
  reason: string;
  started_at: string;
  ends_at: string;
  ended_at: string | null;
  version: number;
};

const COLUMNS = 'id, administrator_id, account_id, reason, started_at, ends_at, ended_at, version';

/**
 * The acting sessions in the database. The version is the optimistic-concurrency check (ADR 8): a session read at version n is
 * stored at n + 1 only if its row is still at n, and otherwise the save is a conflict.
 */
export class PostgresActingSessions implements IActingSessions {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('accounts', ACTING_SESSIONS_SCHEMA);
  }

  async findById(id: string): Promise<ActingSession | null> {
    const row = await this.database.get<Row>(`SELECT ${COLUMNS} FROM acting_sessions WHERE id = ?`, id);
    return row ? ActingSession.fromSnapshot(toSnapshot(row)) : null;
  }

  async findOpenOf(administratorId: string, at: Date): Promise<ActingSession | null> {
    // One open session an administrator (ADR 214, I12): two starts at once are decided one after the other (ADR 217).
    await this.database.lock(`acting-of:${administratorId}`);
    const row = await this.database.get<Row>(
      `SELECT ${COLUMNS} FROM acting_sessions WHERE administrator_id = ? AND ended_at IS NULL AND ends_at > ? ORDER BY seq DESC LIMIT 1`,
      administratorId,
      at.toISOString(),
    );
    return row ? ActingSession.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(session: ActingSession): Promise<IResult<undefined>> {
    const snapshot = session.toSnapshot();

    if (session.version === 0) {
      await this.database.run(
        `INSERT INTO acting_sessions (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        snapshot.id,
        snapshot.administratorId,
        snapshot.accountId,
        snapshot.reason,
        snapshot.startedAt,
        snapshot.endsAt,
        snapshot.endedAt,
        1,
      );
      return Result.ok();
    }

    const changes = await this.database.run(
      'UPDATE acting_sessions SET ended_at = ?, version = ? WHERE id = ? AND version = ?',
      snapshot.endedAt,
      session.version + 1,
      snapshot.id,
      session.version,
    );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Accounts', 'The acting session changed since it was read', {
          id: snapshot.id,
        }),
      );
    }
    return Result.ok();
  }
}

function toSnapshot(row: Row): ActingSessionSnapshot {
  return {
    id: row.id,
    administratorId: row.administrator_id,
    accountId: row.account_id,
    reason: row.reason,
    startedAt: row.started_at,
    endsAt: row.ends_at,
    endedAt: row.ended_at,
    version: row.version,
  };
}
