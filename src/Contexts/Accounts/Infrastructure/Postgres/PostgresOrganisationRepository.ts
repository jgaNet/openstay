import { ConcurrencyConflictException, Id, IResult, Result } from '@Architecture/Domain';

import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';
import { IOrganisationRepository } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationRepository';
import { OrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/Permission';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

type OrganisationRow = {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
  version: number;
};

/** Organisations in the application's database. The version check is the write itself (UPDATE ... WHERE version = ?). */
export class PostgresOrganisationRepository implements IOrganisationRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async findById(id: Id): Promise<Organisation | undefined> {
    const row = (await this.db.writer.get(
      'SELECT id, name, owner_id, created_at, version FROM organisations WHERE id = ?',
      id.value,
    )) as OrganisationRow | undefined;
    if (!row) return undefined;

    const listings = (await this.db.writer.all(
      'SELECT listing_id FROM organisation_listings WHERE organisation_id = ? ORDER BY seq',
      id.value,
    )) as { listing_id: string }[];
    const members = (await this.db.writer.all(
      'SELECT account_id, permission FROM organisation_members WHERE organisation_id = ? ORDER BY seq',
      id.value,
    )) as { account_id: string; permission: OrganisationPermission }[];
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
        await this.db.writer.run(
          'INSERT INTO organisations (id, name, owner_id, created_at, version) VALUES (?, ?, ?, ?, ?)',
          id,
          snapshot.name,
          snapshot.ownerId,
          snapshot.createdAt,
          1,
        );
      } else {
        const { changes } = await this.db.writer.run(
          'UPDATE organisations SET version = ? WHERE id = ? AND version = ?',
          version + 1,
          id,
          version,
        );
        if (Number(changes) === 0) {
          return Result.fail(
            new ConcurrencyConflictException('Accounts', 'The organisation changed since it was read', { id }),
          );
        }
      }
      await this.db.writer.run('DELETE FROM organisation_listings WHERE organisation_id = ?', id);
      for (const listingId of snapshot.listingIds) {
        await this.db.writer.run(
          'INSERT INTO organisation_listings (organisation_id, listing_id) VALUES (?, ?)',
          id,
          listingId,
        );
      }

      await this.db.writer.run('DELETE FROM organisation_members WHERE organisation_id = ?', id);
      for (const member of snapshot.members) {
        await this.db.writer.run(
          'INSERT INTO organisation_members (organisation_id, account_id, permission) VALUES (?, ?, ?)',
          id,
          member.accountId,
          member.permission,
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
