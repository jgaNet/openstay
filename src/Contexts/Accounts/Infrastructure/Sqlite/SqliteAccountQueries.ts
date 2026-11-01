import { IAccountQueries } from '@Contexts/Accounts/Application/Ports/IAccountQueries';
import { AccountView } from '@Contexts/Accounts/Application/ReadModel/AccountView';
import { IAccountContacts } from '@Contexts/Accounts/Domain/Account/Ports/IAccountContacts';
import { IAccountRoles } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRoles';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

/** What screens and other contexts read of accounts, from the reader connection: committed rows only. */
export class SqliteAccountQueries implements IAccountQueries, IAccountRoles, IAccountContacts {
  constructor(private readonly db: SqliteDatabase) {}

  async findView(id: string): Promise<AccountView | undefined> {
    const row = this.db.reader.prepare('SELECT id, email, roles FROM accounts WHERE id = ?').get(id) as
      { id: string; email: string; roles: string } | undefined;
    return row ? { id: row.id, email: row.email, roles: JSON.parse(row.roles) } : undefined;
  }

  async emailOf(accountId: string): Promise<string | undefined> {
    const row = this.db.reader.prepare('SELECT email FROM accounts WHERE id = ?').get(accountId) as
      { email: string } | undefined;
    return row?.email;
  }

  async rolesOf(accountId: string): Promise<string[] | undefined> {
    const row = this.db.reader.prepare('SELECT roles FROM accounts WHERE id = ?').get(accountId) as
      { roles: string } | undefined;
    return row ? JSON.parse(row.roles) : undefined;
  }
}
