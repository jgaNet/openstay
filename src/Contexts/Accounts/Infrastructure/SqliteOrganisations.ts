import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';
import { OrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/OrganisationPermission';
import { IOrganisationMemberships } from '@Contexts/Accounts/Domain/Ports/IOrganisationMemberships';
import { IOrganisationOwners } from '@Contexts/Accounts/Domain/Ports/IOrganisationOwners';
import { IOrganisations } from '@Contexts/Accounts/Application/Ports/IOrganisations';
import { IOrganisationListings } from '@Contexts/Accounts/Application/Ports/IOrganisationListings';
import { IOrganisationQueries } from '@Contexts/Accounts/Application/Ports/IOrganisationQueries';
import { OrganisationReadModel } from '@Contexts/Accounts/Application/ReadModel/OrganisationReadModel';

type OrganisationRow = { id: string; name: string; owner_id: string; created_at: string; version: number };
type MemberRow = { account_id: string; permission: OrganisationPermission };

/**
 * The organisations, their members and the listings they hold, in the application's database: the write side, the read side and
 * the owner and membership facts, each a table or a join of them. A listing is recorded once, whatever the number of times its
 * move is delivered (ADR 27). A save over a newer version is refused, as a listing's is (CONC-OPTIMISTIC, ADR 28).
 */
export class SqliteOrganisations
  implements IOrganisations, IOrganisationQueries, IOrganisationOwners, IOrganisationMemberships, IOrganisationListings
{
  constructor(private database: SqliteDatabase) {
    database.connection.exec(`
      CREATE TABLE IF NOT EXISTS organisations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        version INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS organisations_by_owner ON organisations (owner_id, created_at);
      CREATE TABLE IF NOT EXISTS organisation_listings (
        listing_id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS organisation_listings_by_organisation ON organisation_listings (organisation_id);
      CREATE TABLE IF NOT EXISTS organisation_members (
        organisation_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        permission TEXT NOT NULL,
        PRIMARY KEY (organisation_id, account_id)
      );
      CREATE INDEX IF NOT EXISTS organisation_members_by_account ON organisation_members (account_id);
    `);
  }

  async load(organisationId: string): Promise<Organisation | null> {
    const row = this.database.connection.prepare('SELECT * FROM organisations WHERE id = ?').get(organisationId) as
      OrganisationRow | undefined;
    if (!row) return null;

    return Organisation.fromSnapshot({
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      createdAt: row.created_at,
      version: row.version,
      members: this.membersOf(row.id).map(member => ({ accountId: member.account_id, permission: member.permission })),
    });
  }

  async save(organisation: Organisation): Promise<IResult<unknown>> {
    const snapshot = organisation.toSnapshot();
    const connection = this.database.connection;

    if (snapshot.version === 0) {
      connection
        .prepare('INSERT INTO organisations (id, name, owner_id, created_at, version) VALUES (?, ?, ?, ?, ?)')
        .run(snapshot.id, snapshot.name, snapshot.ownerId, snapshot.createdAt, snapshot.version + 1);
    } else {
      const updated = connection
        .prepare('UPDATE organisations SET version = ? WHERE id = ? AND version = ?')
        .run(snapshot.version + 1, snapshot.id, snapshot.version);
      if (updated.changes === 0) {
        return Result.fail(new ConcurrencyConflictException('Accounts', 'The organisation changed since it was read'));
      }
    }

    // The members are the aggregate's whole set: they are written as it holds them, in the same call that bumped the version.
    connection.prepare('DELETE FROM organisation_members WHERE organisation_id = ?').run(snapshot.id);
    for (const member of snapshot.members) {
      connection
        .prepare('INSERT INTO organisation_members (organisation_id, account_id, permission) VALUES (?, ?, ?)')
        .run(snapshot.id, member.accountId, member.permission);
    }
    return Result.ok();
  }

  async ownerOf(organisationId: string): Promise<string | null> {
    const row = this.database.connection
      .prepare('SELECT owner_id FROM organisations WHERE id = ?')
      .get(organisationId) as Pick<OrganisationRow, 'owner_id'> | undefined;
    return row ? row.owner_id : null;
  }

  async permissionOf({
    accountId,
    organisationId,
  }: {
    accountId: string;
    organisationId: string;
  }): Promise<OrganisationPermission | null> {
    const row = this.database.connection
      .prepare('SELECT permission FROM organisation_members WHERE organisation_id = ? AND account_id = ?')
      .get(organisationId, accountId) as Pick<MemberRow, 'permission'> | undefined;
    return row ? row.permission : null;
  }

  async organisationsOfMember(accountId: string): Promise<string[]> {
    const rows = this.database.connection
      .prepare('SELECT organisation_id FROM organisation_members WHERE account_id = ? ORDER BY rowid')
      .all(accountId) as { organisation_id: string }[];
    return rows.map(row => row.organisation_id);
  }

  async findById(organisationId: string): Promise<OrganisationReadModel | null> {
    const row = this.database.connection.prepare('SELECT * FROM organisations WHERE id = ?').get(organisationId) as
      OrganisationRow | undefined;
    return row ? this.toReadModel(row) : null;
  }

  async findOwnedBy(ownerId: string): Promise<OrganisationReadModel[]> {
    const rows = this.database.connection
      .prepare('SELECT * FROM organisations WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(ownerId) as OrganisationRow[];
    return rows.map(row => this.toReadModel(row));
  }

  async add({ organisationId, listingId }: { organisationId: string; listingId: string }): Promise<void> {
    this.database.connection
      .prepare('INSERT OR IGNORE INTO organisation_listings (listing_id, organisation_id) VALUES (?, ?)')
      .run(listingId, organisationId);
  }

  private membersOf(organisationId: string): MemberRow[] {
    return this.database.connection
      .prepare('SELECT account_id, permission FROM organisation_members WHERE organisation_id = ? ORDER BY rowid')
      .all(organisationId) as MemberRow[];
  }

  private toReadModel(row: OrganisationRow): OrganisationReadModel {
    const listings = this.database.connection
      .prepare('SELECT listing_id FROM organisation_listings WHERE organisation_id = ? ORDER BY rowid')
      .all(row.id) as { listing_id: string }[];
    const members = this.database.connection
      .prepare(
        `SELECT m.account_id, m.permission, a.email FROM organisation_members m
           JOIN accounts a ON a.id = m.account_id WHERE m.organisation_id = ? ORDER BY m.rowid`,
      )
      .all(row.id) as { account_id: string; permission: OrganisationPermission; email: string }[];
    return {
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      listingIds: listings.map(listing => listing.listing_id),
      members: members.map(member => ({ accountId: member.account_id, email: member.email, role: member.permission })),
      createdAt: row.created_at,
    };
  }
}
