import { IOrganisationQueries } from '@Contexts/Accounts/Application/Ports/IOrganisationQueries';
import { OrganisationView } from '@Contexts/Accounts/Application/ReadModel/OrganisationView';
import { IOrganisationMembers } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationMembers';
import { IOrganisationOwners } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationOwners';
import { OrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/Permission';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

type OrganisationRow = {
  id: string;
  name: string;
  owner_id: string;
};

/** What screens and other contexts read of organisations, from the reader connection: committed rows only. */
export class PostgresOrganisationQueries implements IOrganisationQueries, IOrganisationOwners, IOrganisationMembers {
  constructor(private readonly db: PostgresDatabase) {}

  async findView(id: string): Promise<OrganisationView | undefined> {
    const row = (await this.db.reader.get('SELECT id, name, owner_id FROM organisations WHERE id = ?', id)) as
      OrganisationRow | undefined;
    return row ? await this.toView(row) : undefined;
  }

  async ownedBy(ownerId: string): Promise<OrganisationView[]> {
    const rows = (await this.db.reader.all(
      'SELECT id, name, owner_id FROM organisations WHERE owner_id = ? ORDER BY created_at DESC, seq DESC',
      ownerId,
    )) as OrganisationRow[];
    return Promise.all(rows.map(row => this.toView(row)));
  }

  async ownerOf(organisationId: string): Promise<string | undefined> {
    const row = (await this.db.reader.get('SELECT owner_id FROM organisations WHERE id = ?', organisationId)) as
      { owner_id: string } | undefined;
    return row?.owner_id;
  }

  async permissionOf(organisationId: string, accountId: string): Promise<OrganisationPermission | undefined> {
    const row = (await this.db.reader.get(
      'SELECT permission FROM organisation_members WHERE organisation_id = ? AND account_id = ?',
      organisationId,
      accountId,
    )) as { permission: OrganisationPermission } | undefined;
    return row?.permission;
  }

  async membershipsOf(accountId: string): Promise<{ organisationId: string; permission: OrganisationPermission }[]> {
    const rows = (await this.db.reader.all(
      'SELECT organisation_id, permission FROM organisation_members WHERE account_id = ? ORDER BY organisation_id',
      accountId,
    )) as { organisation_id: string; permission: OrganisationPermission }[];
    return rows.map(row => ({ organisationId: row.organisation_id, permission: row.permission }));
  }

  private async toView(row: OrganisationRow): Promise<OrganisationView> {
    const listings = (await this.db.reader.all(
      'SELECT listing_id FROM organisation_listings WHERE organisation_id = ? ORDER BY seq',
      row.id,
    )) as { listing_id: string }[];
    const members = (await this.db.reader.all(
      `SELECT m.account_id, a.email, m.permission
         FROM organisation_members m JOIN accounts a ON a.id = m.account_id
         WHERE m.organisation_id = ? ORDER BY m.seq`,
      row.id,
    )) as { account_id: string; email: string; permission: OrganisationPermission }[];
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
