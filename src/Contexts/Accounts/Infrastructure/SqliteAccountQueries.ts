import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { IAccountQueries, MyAccount } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { AccountRow, accountsTable } from '@Contexts/Accounts/Infrastructure/SqliteAccountStore';

export class SqliteAccountQueries implements IAccountQueries {
  constructor(private readonly source: SqliteDataSource) {
    accountsTable(source);
  }

  async findMyAccount(id: string): Promise<MyAccount | null> {
    const row = this.source.database.prepare('SELECT id, email, roles FROM accounts WHERE id = ?').get(id) as
      Pick<AccountRow, 'id' | 'email' | 'roles'> | undefined;
    return row ? { id: row.id, email: row.email, roles: JSON.parse(row.roles) } : null;
  }
}
