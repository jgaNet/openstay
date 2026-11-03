import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';
import { Email } from '@SharedKernel/Domain';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { AccountCredentials, AccountView } from '@Contexts/Accounts/Domain/Account/AccountReadModels';
import { Administrators } from '@Contexts/Accounts/Domain/Account/Administrators';

/** The accounts' read models, read from the same table the aggregates are saved to. */
export class SqliteAccountQueries implements IAccountQueries {
  constructor(
    private readonly database: SqliteDatabase,
    private readonly administrators: Administrators,
  ) {}

  async findView(id: string): Promise<AccountView | null> {
    const row = this.database.connection.prepare('SELECT id, email, roles FROM accounts WHERE id = ?').get(id) as
      { id: string; email: string; roles: string } | undefined;
    return row ? { id: row.id, email: row.email, roles: JSON.parse(row.roles) } : null;
  }

  async findViewByEmail(email: Email): Promise<AccountView | null> {
    const row = this.database.connection
      .prepare('SELECT id, email, roles FROM accounts WHERE email = ?')
      .get(email.value) as { id: string; email: string; roles: string } | undefined;
    return row ? { id: row.id, email: row.email, roles: JSON.parse(row.roles) } : null;
  }

  async isAdministrator(id: string): Promise<boolean> {
    const view = await this.findView(id);
    return view !== null && this.administrators.includes(view.email);
  }

  async findCredentials(email: Email): Promise<AccountCredentials | null> {
    const row = this.database.connection
      .prepare('SELECT id, password_hash FROM accounts WHERE email = ?')
      .get(email.value) as { id: string; password_hash: string } | undefined;
    return row ? { id: row.id, passwordHash: row.password_hash } : null;
  }
}
