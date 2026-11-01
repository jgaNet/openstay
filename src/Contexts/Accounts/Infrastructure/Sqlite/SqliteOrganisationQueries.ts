import { IOrganisationQueries } from '@Contexts/Accounts/Application/Ports/IOrganisationQueries';
import { OrganisationView } from '@Contexts/Accounts/Application/ReadModel/OrganisationView';
import { IOrganisationOwners } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationOwners';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

type OrganisationRow = {
  id: string;
  name: string;
  owner_id: string;
};

/** What screens and other contexts read of organisations, from the reader connection: committed rows only. */
export class SqliteOrganisationQueries implements IOrganisationQueries, IOrganisationOwners {
  constructor(private readonly db: SqliteDatabase) {}

  async findView(id: string): Promise<OrganisationView | undefined> {
    const row = this.db.reader.prepare('SELECT id, name, owner_id FROM organisations WHERE id = ?').get(id) as
      OrganisationRow | undefined;
    return row ? this.toView(row) : undefined;
  }

  async ownedBy(ownerId: string): Promise<OrganisationView[]> {
    const rows = this.db.reader
      .prepare('SELECT id, name, owner_id FROM organisations WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(ownerId) as OrganisationRow[];
    return rows.map(row => this.toView(row));
  }

  async ownerOf(organisationId: string): Promise<string | undefined> {
    const row = this.db.reader.prepare('SELECT owner_id FROM organisations WHERE id = ?').get(organisationId) as
      { owner_id: string } | undefined;
    return row?.owner_id;
  }

  private toView(row: OrganisationRow): OrganisationView {
    const listings = this.db.reader
      .prepare('SELECT listing_id FROM organisation_listings WHERE organisation_id = ? ORDER BY rowid')
      .all(row.id) as { listing_id: string }[];
    return {
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      listingIds: listings.map(listing => listing.listing_id),
    };
  }
}
