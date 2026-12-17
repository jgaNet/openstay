import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ISignInFailures } from '@Contexts/Accounts/Application/Ports/ISignInFailures';

/** One row per email with failures still counted: their instants, in milliseconds, and the last of them. */
const DDL = `
  CREATE TABLE IF NOT EXISTS sign_in_failures (
    email TEXT PRIMARY KEY,
    failures BIGINT[] NOT NULL,
    last_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sign_in_failures_last_at ON sign_in_failures (last_at);
`;

/**
 * The failed sign-ins in the database (ADR 159): every instance counts in the same row, a restart forgets nothing, and each failure is
 * written on the database's connection of its own (`autonomous()`), committed at once whatever the request's transaction does. A
 * failure is added and the failures no longer counted are dropped in one statement, so two instances counting at once lose none; the
 * rows whose last failure is no longer counted are forgotten as a failure is added.
 */
export class PostgresSignInFailures implements ISignInFailures {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('accounts', DDL);
  }

  async of(key: string, since: Date, now: Date): Promise<Date[]> {
    const [row] = await this.database.autonomous<{ failures: (string | number)[] }>(
      'SELECT failures FROM sign_in_failures WHERE email = ?',
      key,
    );
    return (row?.failures ?? [])
      .map(Number)
      .filter(time => time > since.getTime() && time <= now.getTime())
      .sort((a, b) => a - b)
      .map(time => new Date(time));
  }

  async add(key: string, at: Date, since: Date, keep: number): Promise<void> {
    await this.database.autonomous(
      `INSERT INTO sign_in_failures AS kept (email, failures, last_at) VALUES (?, ARRAY[?::BIGINT], ?)
       ON CONFLICT (email) DO UPDATE SET
         failures = (
           SELECT COALESCE(array_agg(time ORDER BY time), '{}')
           FROM (
             SELECT time FROM unnest(kept.failures || EXCLUDED.failures) AS time
             WHERE time > ? ORDER BY time DESC LIMIT ?
           ) AS recent
         ),
         last_at = GREATEST(kept.last_at, EXCLUDED.last_at)`,
      key,
      at.getTime(),
      at.getTime(),
      since.getTime(),
      keep,
    );
    await this.database.autonomous('DELETE FROM sign_in_failures WHERE last_at <= ?', since.getTime());
  }

  async forget(key: string): Promise<void> {
    await this.database.autonomous('DELETE FROM sign_in_failures WHERE email = ?', key);
  }
}
