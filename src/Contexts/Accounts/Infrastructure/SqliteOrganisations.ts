import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';
import { IOrganisationOwners } from '@Contexts/Accounts/Domain/Ports/IOrganisationOwners';
import { IOrganisations } from '@Contexts/Accounts/Application/Ports/IOrganisations';
import { IOrganisationListings } from '@Contexts/Accounts/Application/Ports/IOrganisationListings';
import { IOrganisationQueries } from '@Contexts/Accounts/Application/Ports/IOrganisationQueries';
import { OrganisationReadModel } from '@Contexts/Accounts/Application/ReadModel/OrganisationReadModel';

type OrganisationRow = { id: string; name: string; owner_id: string; created_at: string; version: number };

/**
 * The organisations and the listings they hold, in the application's database: the write side, the read side and the owner
 * fact of one table each. A listing is recorded once, whatever the number of times its move is delivered (ADR 27).
 */
export class SqliteOrganisations
  implements IOrganisations, IOrganisationQueries, IOrganisationOwners, IOrganisationListings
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
    `);
  }

  async save(organisation: Organisation): Promise<void> {
    const snapshot = organisation.toSnapshot();
    this.database.connection
      .prepare('INSERT INTO organisations (id, name, owner_id, created_at, version) VALUES (?, ?, ?, ?, ?)')
      .run(snapshot.id, snapshot.name, snapshot.ownerId, snapshot.createdAt, snapshot.version + 1);
  }

  async ownerOf(organisationId: string): Promise<string | null> {
    const row = this.database.connection
      .prepare('SELECT owner_id FROM organisations WHERE id = ?')
      .get(organisationId) as Pick<OrganisationRow, 'owner_id'> | undefined;
    return row ? row.owner_id : null;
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

  private toReadModel(row: OrganisationRow): OrganisationReadModel {
    const listings = this.database.connection
      .prepare('SELECT listing_id FROM organisation_listings WHERE organisation_id = ? ORDER BY rowid')
      .all(row.id) as { listing_id: string }[];
    return {
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      listingIds: listings.map(listing => listing.listing_id),
      createdAt: row.created_at,
    };
  }
}
