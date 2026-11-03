import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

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
export class PostgresOrganisations
  implements IOrganisations, IOrganisationQueries, IOrganisationOwners, IOrganisationMemberships, IOrganisationListings
{
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS accounts',
      `CREATE TABLE IF NOT EXISTS accounts.organisations (
        id TEXT PRIMARY KEY,
        seq BIGINT GENERATED ALWAYS AS IDENTITY,
        name TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        version INTEGER NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS organisations_by_owner ON accounts.organisations (owner_id, created_at)',
      `CREATE TABLE IF NOT EXISTS accounts.organisation_listings (
        listing_id TEXT PRIMARY KEY,
        seq BIGINT GENERATED ALWAYS AS IDENTITY,
        organisation_id TEXT NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS organisation_listings_by_organisation ON accounts.organisation_listings (organisation_id)',
      `CREATE TABLE IF NOT EXISTS accounts.organisation_members (
        organisation_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        permission TEXT NOT NULL,
        seq BIGINT GENERATED ALWAYS AS IDENTITY,
        PRIMARY KEY (organisation_id, account_id)
      )`,
      'CREATE INDEX IF NOT EXISTS organisation_members_by_account ON accounts.organisation_members (account_id)',
    );
  }

  async load(organisationId: string): Promise<Organisation | null> {
    const { rows } = await this.database.query<OrganisationRow>('SELECT * FROM accounts.organisations WHERE id = $1', [
      organisationId,
    ]);
    const row = rows[0];
    if (!row) return null;

    const members = await this.membersOf(row.id);
    return Organisation.fromSnapshot({
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      createdAt: row.created_at,
      version: row.version,
      members: members.map(member => ({ accountId: member.account_id, permission: member.permission })),
    });
  }

  async save(organisation: Organisation): Promise<IResult<unknown>> {
    const snapshot = organisation.toSnapshot();

    if (snapshot.version === 0) {
      await this.database.query(
        'INSERT INTO accounts.organisations (id, name, owner_id, created_at, version) VALUES ($1, $2, $3, $4, $5)',
        [snapshot.id, snapshot.name, snapshot.ownerId, snapshot.createdAt, snapshot.version + 1],
      );
    } else {
      const updated = await this.database.query(
        'UPDATE accounts.organisations SET version = $1 WHERE id = $2 AND version = $3',
        [snapshot.version + 1, snapshot.id, snapshot.version],
      );
      if (updated.rowCount === 0) {
        return Result.fail(new ConcurrencyConflictException('Accounts', 'The organisation changed since it was read'));
      }
    }

    // The members are the aggregate's whole set: they are written as it holds them, in the same call that bumped the version.
    await this.database.query('DELETE FROM accounts.organisation_members WHERE organisation_id = $1', [snapshot.id]);
    for (const member of snapshot.members) {
      await this.database.query(
        'INSERT INTO accounts.organisation_members (organisation_id, account_id, permission) VALUES ($1, $2, $3)',
        [snapshot.id, member.accountId, member.permission],
      );
    }
    return Result.ok();
  }

  async ownerOf(organisationId: string): Promise<string | null> {
    const { rows } = await this.database.query<Pick<OrganisationRow, 'owner_id'>>(
      'SELECT owner_id FROM accounts.organisations WHERE id = $1',
      [organisationId],
    );
    const row = rows[0];
    return row ? row.owner_id : null;
  }

  async permissionOf({
    accountId,
    organisationId,
  }: {
    accountId: string;
    organisationId: string;
  }): Promise<OrganisationPermission | null> {
    const { rows } = await this.database.query<Pick<MemberRow, 'permission'>>(
      'SELECT permission FROM accounts.organisation_members WHERE organisation_id = $1 AND account_id = $2',
      [organisationId, accountId],
    );
    const row = rows[0];
    return row ? row.permission : null;
  }

  async organisationsOfMember(accountId: string): Promise<string[]> {
    const { rows } = await this.database.query<{ organisation_id: string }>(
      'SELECT organisation_id FROM accounts.organisation_members WHERE account_id = $1 ORDER BY seq',
      [accountId],
    );
    return rows.map(row => row.organisation_id);
  }

  async findById(organisationId: string): Promise<OrganisationReadModel | null> {
    const { rows } = await this.database.query<OrganisationRow>('SELECT * FROM accounts.organisations WHERE id = $1', [
      organisationId,
    ]);
    return rows[0] ? this.toReadModel(rows[0]) : null;
  }

  async findOwnedBy(ownerId: string): Promise<OrganisationReadModel[]> {
    const { rows } = await this.database.query<OrganisationRow>(
      'SELECT * FROM accounts.organisations WHERE owner_id = $1 ORDER BY created_at COLLATE "C" DESC, seq DESC',
      [ownerId],
    );
    return Promise.all(rows.map(row => this.toReadModel(row)));
  }

  async add({ organisationId, listingId }: { organisationId: string; listingId: string }): Promise<void> {
    await this.database.query(
      'INSERT INTO accounts.organisation_listings (listing_id, organisation_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [listingId, organisationId],
    );
  }

  private async membersOf(organisationId: string): Promise<MemberRow[]> {
    const { rows } = await this.database.query<MemberRow>(
      'SELECT account_id, permission FROM accounts.organisation_members WHERE organisation_id = $1 ORDER BY seq',
      [organisationId],
    );
    return rows;
  }

  private async toReadModel(row: OrganisationRow): Promise<OrganisationReadModel> {
    const { rows: listings } = await this.database.query<{ listing_id: string }>(
      'SELECT listing_id FROM accounts.organisation_listings WHERE organisation_id = $1 ORDER BY seq',
      [row.id],
    );
    const { rows: members } = await this.database.query<{
      account_id: string;
      permission: OrganisationPermission;
      email: string;
    }>(
      `SELECT m.account_id, m.permission, a.email FROM accounts.organisation_members m
         JOIN accounts.accounts a ON a.id = m.account_id WHERE m.organisation_id = $1 ORDER BY m.seq`,
      [row.id],
    );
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
