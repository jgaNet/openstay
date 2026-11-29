import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IAccountLinkQueries } from '@Contexts/Accounts/Domain/AccountLink/Ports/IAccountLinkQueries';
import { AccountLinkView } from '@Contexts/Accounts/Domain/AccountLink/AccountLinkReadModels';

type Row = { id: string; issuer: string; subject: string; linked_at: string };

/** The links' read models, read from the table PostgresAccountLinks keeps; a removed link is in none of them. */
export class PostgresAccountLinkQueries implements IAccountLinkQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findAccountOf(issuer: string, subject: string): Promise<string | null> {
    const row = await this.database.get<{ account_id: string }>(
      'SELECT account_id FROM account_links WHERE issuer = ? AND subject = ? AND unlinked_at IS NULL',
      issuer,
      subject,
    );
    return row?.account_id ?? null;
  }

  async findViewsOf(accountId: string): Promise<AccountLinkView[]> {
    const rows = await this.database.all<Row>(
      'SELECT id, issuer, subject, linked_at FROM account_links WHERE account_id = ? AND unlinked_at IS NULL ORDER BY seq DESC',
      accountId,
    );
    return rows.map(row => ({ id: row.id, issuer: row.issuer, subject: row.subject, linkedAt: row.linked_at }));
  }
}
