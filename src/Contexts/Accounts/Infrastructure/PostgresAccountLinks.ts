import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { AccountLink, AccountLinkSnapshot } from '@Contexts/Accounts/Domain/AccountLink/AccountLink';
import { IAccountLinks } from '@Contexts/Accounts/Application/Ports/IAccountLinks';

/**
 * One row per link, removed ones kept with the time they were removed. A subject of an issuer has at most one standing link
 * (the partial unique index), which is what the transport reads a caller from; `seq` is the order the links were made in.
 */
export const ACCOUNT_LINKS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS account_links (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    account_id TEXT NOT NULL,
    issuer TEXT NOT NULL,
    subject TEXT NOT NULL,
    linked_at TEXT NOT NULL,
    unlinked_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS account_links_standing ON account_links (issuer, subject) WHERE unlinked_at IS NULL;
  CREATE INDEX IF NOT EXISTS account_links_by_account ON account_links (account_id, seq);
`;

type Row = {
  id: string;
  account_id: string;
  issuer: string;
  subject: string;
  linked_at: string;
  unlinked_at: string | null;
  version: number;
};

const COLUMNS = 'id, account_id, issuer, subject, linked_at, unlinked_at, version';

/**
 * The links in the database. The version is the optimistic-concurrency check (ADR 8): a link read at version n is stored at
 * n + 1 only if its row is still at n, and otherwise the save is a conflict.
 */
export class PostgresAccountLinks implements IAccountLinks {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('accounts', ACCOUNT_LINKS_SCHEMA);
  }

  async findById(id: string): Promise<AccountLink | null> {
    const row = await this.database.get<Row>(`SELECT ${COLUMNS} FROM account_links WHERE id = ?`, id);
    return row ? AccountLink.fromSnapshot(toSnapshot(row)) : null;
  }

  async findStanding(issuer: string, subject: string): Promise<AccountLink | null> {
    const row = await this.database.get<Row>(
      `SELECT ${COLUMNS} FROM account_links WHERE issuer = ? AND subject = ? AND unlinked_at IS NULL`,
      issuer,
      subject,
    );
    return row ? AccountLink.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(link: AccountLink): Promise<IResult<undefined>> {
    const snapshot = link.toSnapshot();

    if (link.version === 0) {
      await this.database.run(
        `INSERT INTO account_links (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        snapshot.id,
        snapshot.accountId,
        snapshot.issuer,
        snapshot.subject,
        snapshot.linkedAt,
        snapshot.unlinkedAt,
        1,
      );
      return Result.ok();
    }

    const changes = await this.database.run(
      'UPDATE account_links SET unlinked_at = ?, version = ? WHERE id = ? AND version = ?',
      snapshot.unlinkedAt,
      link.version + 1,
      snapshot.id,
      link.version,
    );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Accounts', 'The link changed since it was read', { id: snapshot.id }),
      );
    }
    return Result.ok();
  }
}

function toSnapshot(row: Row): AccountLinkSnapshot {
  return {
    id: row.id,
    accountId: row.account_id,
    issuer: row.issuer,
    subject: row.subject,
    linkedAt: row.linked_at,
    unlinkedAt: row.unlinked_at,
    version: row.version,
  };
}
