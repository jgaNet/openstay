import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Organisation, MemberSnapshot } from '@Contexts/Accounts/Domain/Organisation/Organisation';
import { Permission } from '@Contexts/Accounts/Domain/Organisation/Permission';
import { IOrganisations } from '@Contexts/Accounts/Application/Ports/IOrganisations';

/**
 * `seq` is the order the organisations were created in: an owner's list reads it newest first. A member's `seq` is the order
 * it was brought in, and the members of an organisation are read in that order.
 */
export const ORGANISATIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS organisations (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    owner_id TEXT NOT NULL,
    name TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS organisations_by_owner ON organisations (owner_id, seq);
  CREATE TABLE IF NOT EXISTS organisation_members (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    organisation_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    permission TEXT NOT NULL,
    UNIQUE (organisation_id, account_id)
  );
  CREATE INDEX IF NOT EXISTS organisation_members_by_account ON organisation_members (account_id);
`;

type Row = { id: string; owner_id: string; name: string; version: number };
type MemberRow = { account_id: string; permission: string };

/**
 * The organisations in the database, members included. The version is the optimistic-concurrency check (ADR 8): an
 * organisation read at version n is stored at n + 1 only if its row is still at n, and otherwise the save is a conflict,
 * and no member is written with it.
 */
export class SqliteOrganisations implements IOrganisations {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(ORGANISATIONS_SCHEMA);
  }

  async findById(id: string): Promise<Organisation | null> {
    const { connection } = this.database;
    const row = connection.prepare('SELECT id, owner_id, name, version FROM organisations WHERE id = ?').get(id) as
      Row | undefined;
    if (!row) return null;

    const members = connection
      .prepare('SELECT account_id, permission FROM organisation_members WHERE organisation_id = ? ORDER BY seq')
      .all(id) as MemberRow[];

    return Organisation.fromSnapshot({
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      version: row.version,
      members: members.map(member => ({ accountId: member.account_id, permission: member.permission as Permission })),
    });
  }

  async save(organisation: Organisation): Promise<IResult<undefined>> {
    const { connection } = this.database;
    const snapshot = organisation.toSnapshot();

    if (organisation.version === 0) {
      connection
        .prepare('INSERT INTO organisations (id, owner_id, name, version) VALUES (?, ?, ?, ?)')
        .run(snapshot.id, snapshot.ownerId, snapshot.name, 1);
    } else {
      const { changes } = connection
        .prepare('UPDATE organisations SET name = ?, version = ? WHERE id = ? AND version = ?')
        .run(snapshot.name, organisation.version + 1, snapshot.id, organisation.version);

      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Accounts', 'The organisation changed since it was read', {
            id: snapshot.id,
          }),
        );
      }
    }

    this.saveMembers(snapshot.id, snapshot.members);
    return Result.ok();
  }

  /** Brings the stored members to the ones the aggregate holds: the removed ones leave, the others are added or changed. */
  private saveMembers(organisationId: string, members: MemberSnapshot[]): void {
    const { connection } = this.database;
    connection
      .prepare(
        'DELETE FROM organisation_members WHERE organisation_id = ? AND account_id NOT IN (SELECT value FROM json_each(?))',
      )
      .run(organisationId, JSON.stringify(members.map(member => member.accountId)));

    const upsert = connection.prepare(
      'INSERT INTO organisation_members (organisation_id, account_id, permission) VALUES (?, ?, ?) ' +
        'ON CONFLICT (organisation_id, account_id) DO UPDATE SET permission = excluded.permission',
    );
    for (const member of members) upsert.run(organisationId, member.accountId, member.permission);
  }
}
