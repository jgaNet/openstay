import { IOrganisationQueries } from '@Contexts/Accounts/Application/Ports/IOrganisationQueries';
import { OrganisationView } from '@Contexts/Accounts/Application/ReadModel/OrganisationView';
import { IOrganisationMembers } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationMembers';
import { IOrganisationOwners } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationOwners';
import { OrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/Permission';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

type OrganisationRow = {
  id: string;
  name: string;
  owner_id: string;
};

/** What screens and other contexts read of organisations, from the reader connection: committed rows only. */
export class SqliteOrganisationQueries implements IOrganisationQueries, IOrganisationOwners, IOrganisationMembers {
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

  async permissionOf(organisationId: string, accountId: string): Promise<OrganisationPermission | undefined> {
    const row = this.db.reader
      .prepare('SELECT permission FROM organisation_members WHERE organisation_id = ? AND account_id = ?')
      .get(organisationId, accountId) as { permission: OrganisationPermission } | undefined;
    return row?.permission;
  }

  async membershipsOf(accountId: string): Promise<{ organisationId: string; permission: OrganisationPermission }[]> {
    const rows = this.db.reader
      .prepare(
        'SELECT organisation_id, permission FROM organisation_members WHERE account_id = ? ORDER BY organisation_id',
      )
      .all(accountId) as { organisation_id: string; permission: OrganisationPermission }[];
    return rows.map(row => ({ organisationId: row.organisation_id, permission: row.permission }));
  }

  private toView(row: OrganisationRow): OrganisationView {
    const listings = this.db.reader
      .prepare('SELECT listing_id FROM organisation_listings WHERE organisation_id = ? ORDER BY rowid')
      .all(row.id) as { listing_id: string }[];
    const members = this.db.reader
      .prepare(
        `SELECT m.account_id, a.email, m.permission
         FROM organisation_members m JOIN accounts a ON a.id = m.account_id
         WHERE m.organisation_id = ? ORDER BY m.rowid`,
      )
      .all(row.id) as { account_id: string; email: string; permission: OrganisationPermission }[];
    return {
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      listingIds: listings.map(listing => listing.listing_id),
      members: members.map(member => ({
        accountId: member.account_id,
        email: member.email,
        role: member.permission,
      })),
    };
  }
}
