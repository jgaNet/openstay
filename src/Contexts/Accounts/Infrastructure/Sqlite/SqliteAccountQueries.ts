import { IAccountQueries } from '@Contexts/Accounts/Application/Ports/IAccountQueries';
import { AccountView } from '@Contexts/Accounts/Application/ReadModel/AccountView';

import type { SqliteDatabase } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteDatabase';

/** What screens read of accounts, from the reader connection: committed rows only. */
export class SqliteAccountQueries implements IAccountQueries {
  constructor(private readonly db: SqliteDatabase) {}

  async findView(id: string): Promise<AccountView | undefined> {
    const row = this.db.reader.prepare('SELECT id, email, roles FROM accounts WHERE id = ?').get(id) as
      { id: string; email: string; roles: string } | undefined;
    return row ? { id: row.id, email: row.email, roles: JSON.parse(row.roles) } : undefined;
  }
}
