import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ISuspendedHosts } from '@Contexts/Booking/Application/Ports/ISuspendedHosts';

/** The accounts whose hosts are suspended, one row each: written by the suspension's reactions, in their transactions. */
export const SUSPENDED_HOSTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS suspended_hosts (
    account_id TEXT NOT NULL PRIMARY KEY
  );
`;

/** The suspended hosts in the database, shared by every server on it. */
export class PostgresSuspendedHosts implements ISuspendedHosts {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('suspended-host', SUSPENDED_HOSTS_SCHEMA);
  }

  /**
   * Within a transaction, read and written under the host's suspension lock (ADR 217): a stay booked or held while the host is being
   * suspended waits for the suspension, and is then refused, or is made first and cancelled by it (ADR 214, I12).
   */
  async isSuspended(accountId: string): Promise<boolean> {
    await this.database.lock(suspensionLock(accountId));
    const row = await this.database.get<{ account_id: string }>(
      'SELECT account_id FROM suspended_hosts WHERE account_id = ?',
      accountId,
    );
    return row !== undefined;
  }

  async suspendedAmong(accountIds: string[]): Promise<Set<string>> {
    if (accountIds.length === 0) return new Set();
    const marks = accountIds.map(() => '?').join(', ');
    const rows = await this.database.all<{ account_id: string }>(
      `SELECT account_id FROM suspended_hosts WHERE account_id IN (${marks})`,
      ...accountIds,
    );
    return new Set(rows.map(row => row.account_id));
  }

  async suspend(accountId: string): Promise<void> {
    await this.database.lock(suspensionLock(accountId));
    await this.database.run(
      'INSERT INTO suspended_hosts (account_id) VALUES (?) ON CONFLICT (account_id) DO NOTHING',
      accountId,
    );
  }

  async reinstate(accountId: string): Promise<void> {
    await this.database.lock(suspensionLock(accountId));
    await this.database.run('DELETE FROM suspended_hosts WHERE account_id = ?', accountId);
  }
}

function suspensionLock(accountId: string): string {
  return `suspension-of:${accountId}`;
}
