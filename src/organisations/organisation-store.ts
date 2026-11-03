import { randomUUID } from 'node:crypto';
import { Database } from '../database';
import type { MemberRole, Organisation, OrganisationMember } from './organisation';

interface OrganisationRow {
  id: string;
  owner_id: string;
  name: string;
}

interface MemberRow {
  account_id: string;
  email: string;
  role: MemberRole;
}

/** Reads and writes organisations, their members, and the organisation each listing belongs to. */
export class OrganisationStore {
  constructor(private readonly db: Database) {}

  async create(ownerId: string, name: string): Promise<string> {
    const id = randomUUID();
    await this.db.run('INSERT INTO organisations (id, owner_id, name, created_at) VALUES ($1, $2, $3, $4)', [
      id,
      ownerId,
      name,
      new Date().toISOString(),
    ]);
    return id;
  }

  /** The organisation `id`, when `ownerId` owns it. Another account's organisation does not exist for them: undefined. */
  async findOwned(id: string, ownerId: string): Promise<Organisation | undefined> {
    const row = await this.db.get<OrganisationRow>(
      'SELECT id, owner_id, name FROM organisations WHERE id = $1 AND owner_id = $2',
      [id, ownerId],
    );
    return row && this.toOrganisation(row);
  }

  /**
   * The organisation `id`, when `accountId` owns it or is one of its members, in any role. Anyone else does not see it:
   * undefined.
   */
  async findVisible(id: string, accountId: string): Promise<Organisation | undefined> {
    const row = await this.db.get<OrganisationRow>(
      `SELECT id, owner_id, name FROM organisations WHERE id = $1 AND (
         owner_id = $2 OR EXISTS (
           SELECT 1 FROM organisation_members WHERE organisation_id = organisations.id AND account_id = $3
         ))`,
      [id, accountId, accountId],
    );
    return row && this.toOrganisation(row);
  }

  /** The organisations `ownerId` owns, the most recently created first. */
  async listOwnedBy(ownerId: string): Promise<Organisation[]> {
    const rows = await this.db.all<OrganisationRow>(
      'SELECT id, owner_id, name FROM organisations WHERE owner_id = $1 ORDER BY created_at DESC, seq DESC',
      [ownerId],
    );
    return Promise.all(rows.map(row => this.toOrganisation(row)));
  }

  /**
   * Moves a listing into an organisation. A listing already in one is not moved, and this answers `already-in-organisation`
   * (the check and the write are one transaction, so two moves at once cannot both succeed).
   */
  async moveListing(listingId: string, organisationId: string): Promise<'moved' | 'already-in-organisation'> {
    return this.db.transaction(async () => {
      const { organisation_id } = (await this.db.get<{ organisation_id: string | null }>(
        'SELECT organisation_id FROM listings WHERE id = $1',
        [listingId],
      )) as { organisation_id: string | null };
      if (organisation_id !== null) {
        return 'already-in-organisation';
      }
      await this.db.run('UPDATE listings SET organisation_id = $1 WHERE id = $2', [organisationId, listingId]);
      return 'moved';
    });
  }

  /**
   * Adds `accountId` to the organisation as `role`, or, when it is a member already, changes its role and keeps its place
   * in the list. Answers `added` or `updated`, so the caller can tell a new member from a changed one.
   */
  async setMember(organisationId: string, accountId: string, role: MemberRole): Promise<'added' | 'updated'> {
    return this.db.transaction(async () => {
      if ((await this.memberRole(organisationId, accountId)) === undefined) {
        await this.db.run(
          'INSERT INTO organisation_members (organisation_id, account_id, role, added_at) VALUES ($1, $2, $3, $4)',
          [organisationId, accountId, role, new Date().toISOString()],
        );
        return 'added';
      }
      await this.db.run('UPDATE organisation_members SET role = $1 WHERE organisation_id = $2 AND account_id = $3', [
        role,
        organisationId,
        accountId,
      ]);
      return 'updated';
    });
  }

  /** Takes `accountId` out of the organisation. Answers whether it was a member: one that was not is untouched. */
  async removeMember(organisationId: string, accountId: string): Promise<boolean> {
    const changes = await this.db.run(
      'DELETE FROM organisation_members WHERE organisation_id = $1 AND account_id = $2',
      [organisationId, accountId],
    );
    return changes > 0;
  }

  /** The role `accountId` has in the organisation, or undefined when it is not a member. The owner is no member. */
  async memberRole(organisationId: string, accountId: string): Promise<MemberRole | undefined> {
    const row = await this.db.get<{ role: MemberRole }>(
      'SELECT role FROM organisation_members WHERE organisation_id = $1 AND account_id = $2',
      [organisationId, accountId],
    );
    return row?.role;
  }

  /** Whether `accountId` is a member of at least one organisation, in any role. */
  async isMember(accountId: string): Promise<boolean> {
    return (
      (await this.db.get('SELECT 1 FROM organisation_members WHERE account_id = $1 LIMIT 1', [accountId])) !== undefined
    );
  }

  /** The listings in an organisation, the most recently created first. */
  private async listingIdsOf(organisationId: string): Promise<string[]> {
    const rows = await this.db.all<{ id: string }>(
      'SELECT id FROM listings WHERE organisation_id = $1 ORDER BY created_at DESC, seq DESC',
      [organisationId],
    );
    return rows.map(row => row.id);
  }

  /** The members of an organisation, the first added first. */
  private async membersOf(organisationId: string): Promise<OrganisationMember[]> {
    const rows = await this.db.all<MemberRow>(
      `SELECT organisation_members.account_id, accounts.email, organisation_members.role
       FROM organisation_members JOIN accounts ON accounts.id = organisation_members.account_id
       WHERE organisation_members.organisation_id = $1 ORDER BY organisation_members.seq`,
      [organisationId],
    );
    return rows.map(row => ({ accountId: row.account_id, email: row.email, role: row.role }));
  }

  private async toOrganisation(row: OrganisationRow): Promise<Organisation> {
    return {
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      listingIds: await this.listingIdsOf(row.id),
      members: await this.membersOf(row.id),
    };
  }
}
