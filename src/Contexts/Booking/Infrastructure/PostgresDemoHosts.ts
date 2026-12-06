import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IDemoHosts } from '@Contexts/Booking/Application/Ports/IDemoHosts';

/** The accounts whose hosts are demo accounts, one row each: written by the demo mark's reactions, in their transactions. */
export const DEMO_HOSTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS demo_hosts (
    account_id TEXT NOT NULL PRIMARY KEY
  );
`;

/** The demo hosts in the database, shared by every server on it. */
export class PostgresDemoHosts implements IDemoHosts {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('demo-host', DEMO_HOSTS_SCHEMA);
  }

  async isDemo(accountId: string): Promise<boolean> {
    const row = await this.database.get<{ account_id: string }>(
      'SELECT account_id FROM demo_hosts WHERE account_id = ?',
      accountId,
    );
    return row !== undefined;
  }

  async demoAmong(accountIds: string[]): Promise<Set<string>> {
    if (accountIds.length === 0) return new Set();
    const marks = accountIds.map(() => '?').join(', ');
    const rows = await this.database.all<{ account_id: string }>(
      `SELECT account_id FROM demo_hosts WHERE account_id IN (${marks})`,
      ...accountIds,
    );
    return new Set(rows.map(row => row.account_id));
  }

  async mark(accountId: string): Promise<void> {
    await this.database.run(
      'INSERT INTO demo_hosts (account_id) VALUES (?) ON CONFLICT (account_id) DO NOTHING',
      accountId,
    );
  }

  async unmark(accountId: string): Promise<void> {
    await this.database.run('DELETE FROM demo_hosts WHERE account_id = ?', accountId);
  }
}
