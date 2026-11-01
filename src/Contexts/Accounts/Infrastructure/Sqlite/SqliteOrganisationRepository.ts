import { ConcurrencyConflictException, Id, IResult, Result } from '@Architecture/Domain';

import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';
import { IOrganisationRepository } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationRepository';
import { OrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/Permission';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

type OrganisationRow = {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
  version: number;
};

/** Organisations in the application's database. The version check is the write itself (UPDATE ... WHERE version = ?). */
export class SqliteOrganisationRepository implements IOrganisationRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async findById(id: Id): Promise<Organisation | undefined> {
    const row = this.db.writer
      .prepare('SELECT id, name, owner_id, created_at, version FROM organisations WHERE id = ?')
      .get(id.value) as OrganisationRow | undefined;
    if (!row) return undefined;

    const listings = this.db.writer
      .prepare('SELECT listing_id FROM organisation_listings WHERE organisation_id = ? ORDER BY rowid')
      .all(id.value) as { listing_id: string }[];
    const members = this.db.writer
      .prepare('SELECT account_id, permission FROM organisation_members WHERE organisation_id = ? ORDER BY rowid')
      .all(id.value) as { account_id: string; permission: OrganisationPermission }[];
    return Organisation.fromSnapshot({
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      createdAt: row.created_at,
      listingIds: listings.map(listing => listing.listing_id),
      members: members.map(member => ({ accountId: member.account_id, permission: member.permission })),
      version: Number(row.version),
    });
  }

  async save(organisation: Organisation): Promise<IResult<unknown>> {
    const snapshot = organisation.toSnapshot();
    const { id, version } = snapshot;
    try {
      if (version === 0) {
        this.db.writer
          .prepare('INSERT INTO organisations (id, name, owner_id, created_at, version) VALUES (?, ?, ?, ?, ?)')
          .run(id, snapshot.name, snapshot.ownerId, snapshot.createdAt, 1);
      } else {
        const { changes } = this.db.writer
          .prepare('UPDATE organisations SET version = ? WHERE id = ? AND version = ?')
          .run(version + 1, id, version);
        if (Number(changes) === 0) {
          return Result.fail(
            new ConcurrencyConflictException('Accounts', 'The organisation changed since it was read', { id }),
          );
        }
      }
      this.db.writer.prepare('DELETE FROM organisation_listings WHERE organisation_id = ?').run(id);
      const insertListing = this.db.writer.prepare(
        'INSERT INTO organisation_listings (organisation_id, listing_id) VALUES (?, ?)',
      );
      for (const listingId of snapshot.listingIds) insertListing.run(id, listingId);

      this.db.writer.prepare('DELETE FROM organisation_members WHERE organisation_id = ?').run(id);
      const insertMember = this.db.writer.prepare(
        'INSERT INTO organisation_members (organisation_id, account_id, permission) VALUES (?, ?, ?)',
      );
      for (const member of snapshot.members) insertMember.run(id, member.accountId, member.permission);
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
