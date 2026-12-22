import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ITesters } from '@Contexts/Booking/Application/Ports/ITesters';

/** The test accounts (ADR 212), one row each: written by the test mark's reactions, in their transactions. */
export const TESTERS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS testers (
    account_id TEXT NOT NULL PRIMARY KEY
  );
`;

/** The test accounts in the database, shared by every server on it. */
export class PostgresTesters implements ITesters {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('tester', TESTERS_SCHEMA);
  }

  async isTester(accountId: string): Promise<boolean> {
    const row = await this.database.get<{ account_id: string }>(
      'SELECT account_id FROM testers WHERE account_id = ?',
      accountId,
    );
    return row !== undefined;
  }

  async testersAmong(accountIds: string[]): Promise<Set<string>> {
    if (accountIds.length === 0) return new Set();
    const marks = accountIds.map(() => '?').join(', ');
    const rows = await this.database.all<{ account_id: string }>(
      `SELECT account_id FROM testers WHERE account_id IN (${marks})`,
      ...accountIds,
    );
    return new Set(rows.map(row => row.account_id));
  }

  async mark(accountId: string): Promise<void> {
    await this.database.run(
      'INSERT INTO testers (account_id) VALUES (?) ON CONFLICT (account_id) DO NOTHING',
      accountId,
    );
  }

  async unmark(accountId: string): Promise<void> {
    await this.database.run('DELETE FROM testers WHERE account_id = ?', accountId);
  }
}
