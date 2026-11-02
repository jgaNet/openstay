import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';
import { IOrganisations } from '@Contexts/Accounts/Application/Ports/IOrganisations';

/** `seq` is the order the organisations were created in: an owner's list reads it newest first. */
export const ORGANISATIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS organisations (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    owner_id TEXT NOT NULL,
    name TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS organisations_by_owner ON organisations (owner_id, seq);
`;

/**
 * The organisations in the database. The version is the optimistic-concurrency check (ADR 8): an organisation read at
 * version n is stored at n + 1 only if its row is still at n, and otherwise the save is a conflict.
 */
export class SqliteOrganisations implements IOrganisations {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(ORGANISATIONS_SCHEMA);
  }

  async save(organisation: Organisation): Promise<IResult<undefined>> {
    const { connection } = this.database;
    const snapshot = organisation.toSnapshot();

    if (organisation.version === 0) {
      connection
        .prepare('INSERT INTO organisations (id, owner_id, name, version) VALUES (?, ?, ?, ?)')
        .run(snapshot.id, snapshot.ownerId, snapshot.name, 1);
      return Result.ok();
    }

    const { changes } = connection
      .prepare('UPDATE organisations SET name = ?, version = ? WHERE id = ? AND version = ?')
      .run(snapshot.name, organisation.version + 1, snapshot.id, organisation.version);

    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Accounts', 'The organisation changed since it was read', { id: snapshot.id }),
      );
    }
    return Result.ok();
  }
}
