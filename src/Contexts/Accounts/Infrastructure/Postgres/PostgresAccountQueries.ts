import { IAccountQueries } from '@Contexts/Accounts/Application/Ports/IAccountQueries';
import { AccountView } from '@Contexts/Accounts/Application/ReadModel/AccountView';
import { IAccountContacts } from '@Contexts/Accounts/Domain/Account/Ports/IAccountContacts';
import { IAccountRoles } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRoles';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

/** What screens and other contexts read of accounts, from the reader connection: committed rows only. */
export class PostgresAccountQueries implements IAccountQueries, IAccountRoles, IAccountContacts {
  constructor(private readonly db: PostgresDatabase) {}

  async findView(id: string): Promise<AccountView | undefined> {
    const row = (await this.db.reader.get(
      'SELECT id, email, roles FROM accounts WHERE id = ? AND closed_at IS NULL',
      id,
    )) as { id: string; email: string; roles: string } | undefined;
    return row ? { id: row.id, email: row.email, roles: JSON.parse(row.roles) } : undefined;
  }

  async emailOf(accountId: string): Promise<string | undefined> {
    // A closed account has no email, and its contact is never shown again (docs/adr/0051).
    const row = (await this.db.reader.get(
      'SELECT email FROM accounts WHERE id = ? AND closed_at IS NULL',
      accountId,
    )) as { email: string | null } | undefined;
    return row?.email ?? undefined;
  }

  async rolesOf(accountId: string): Promise<string[] | undefined> {
    const row = (await this.db.reader.get('SELECT roles FROM accounts WHERE id = ?', accountId)) as
      { roles: string } | undefined;
    return row ? JSON.parse(row.roles) : undefined;
  }
}
