import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../database';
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
  constructor(private readonly db: DatabaseSync) {}

  create(ownerId: string, name: string): string {
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO organisations (id, owner_id, name, created_at) VALUES (?, ?, ?, ?)')
      .run(id, ownerId, name, new Date().toISOString());
    return id;
  }

  /** The organisation `id`, when `ownerId` owns it. Another account's organisation does not exist for them: undefined. */
  findOwned(id: string, ownerId: string): Organisation | undefined {
    const row = this.db
      .prepare('SELECT id, owner_id, name FROM organisations WHERE id = ? AND owner_id = ?')
      .get(id, ownerId) as OrganisationRow | undefined;
    return row && this.toOrganisation(row);
  }

  /**
   * The organisation `id`, when `accountId` owns it or is one of its members, in any role. Anyone else does not see it:
   * undefined.
   */
  findVisible(id: string, accountId: string): Organisation | undefined {
    const row = this.db
      .prepare(
        `SELECT id, owner_id, name FROM organisations WHERE id = ? AND (
           owner_id = ? OR EXISTS (
             SELECT 1 FROM organisation_members WHERE organisation_id = organisations.id AND account_id = ?
           ))`,
      )
      .get(id, accountId, accountId) as OrganisationRow | undefined;
    return row && this.toOrganisation(row);
  }

  /** The organisations `ownerId` owns, the most recently created first. */
  listOwnedBy(ownerId: string): Organisation[] {
    const rows = this.db
      .prepare('SELECT id, owner_id, name FROM organisations WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(ownerId) as unknown as OrganisationRow[];
    return rows.map(row => this.toOrganisation(row));
  }

  /**
   * Moves a listing into an organisation. A listing already in one is not moved, and this answers `already-in-organisation`
   * (the check and the write are one transaction, so two moves at once cannot both succeed).
   */
  moveListing(listingId: string, organisationId: string): 'moved' | 'already-in-organisation' {
    return transaction(this.db, () => {
      const { organisation_id } = this.db
        .prepare('SELECT organisation_id FROM listings WHERE id = ?')
        .get(listingId) as unknown as { organisation_id: string | null };
      if (organisation_id !== null) {
        return 'already-in-organisation';
      }
      this.db.prepare('UPDATE listings SET organisation_id = ? WHERE id = ?').run(organisationId, listingId);
      return 'moved';
    });
  }

  /**
   * Adds `accountId` to the organisation as `role`, or, when it is a member already, changes its role and keeps its place
   * in the list. Answers `added` or `updated`, so the caller can tell a new member from a changed one.
   */
  setMember(organisationId: string, accountId: string, role: MemberRole): 'added' | 'updated' {
    return transaction(this.db, () => {
      if (this.memberRole(organisationId, accountId) === undefined) {
        this.db
          .prepare('INSERT INTO organisation_members (organisation_id, account_id, role, added_at) VALUES (?, ?, ?, ?)')
          .run(organisationId, accountId, role, new Date().toISOString());
        return 'added';
      }
      this.db
        .prepare('UPDATE organisation_members SET role = ? WHERE organisation_id = ? AND account_id = ?')
        .run(role, organisationId, accountId);
      return 'updated';
    });
  }

  /** Takes `accountId` out of the organisation. Answers whether it was a member: one that was not is untouched. */
  removeMember(organisationId: string, accountId: string): boolean {
    const { changes } = this.db
      .prepare('DELETE FROM organisation_members WHERE organisation_id = ? AND account_id = ?')
      .run(organisationId, accountId);
    return Number(changes) > 0;
  }

  /** The role `accountId` has in the organisation, or undefined when it is not a member. The owner is no member. */
  memberRole(organisationId: string, accountId: string): MemberRole | undefined {
    const row = this.db
      .prepare('SELECT role FROM organisation_members WHERE organisation_id = ? AND account_id = ?')
      .get(organisationId, accountId) as { role: MemberRole } | undefined;
    return row?.role;
  }

  /** Whether `accountId` is a member of at least one organisation, in any role. */
  isMember(accountId: string): boolean {
    return (
      this.db.prepare('SELECT 1 FROM organisation_members WHERE account_id = ? LIMIT 1').get(accountId) !== undefined
    );
  }

  /** The listings in an organisation, the most recently created first. */
  private listingIdsOf(organisationId: string): string[] {
    const rows = this.db
      .prepare('SELECT id FROM listings WHERE organisation_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(organisationId) as unknown as { id: string }[];
    return rows.map(row => row.id);
  }

  /** The members of an organisation, the first added first. */
  private membersOf(organisationId: string): OrganisationMember[] {
    const rows = this.db
      .prepare(
        `SELECT organisation_members.account_id, accounts.email, organisation_members.role
         FROM organisation_members JOIN accounts ON accounts.id = organisation_members.account_id
         WHERE organisation_members.organisation_id = ? ORDER BY organisation_members.rowid`,
      )
      .all(organisationId) as unknown as MemberRow[];
    return rows.map(row => ({ accountId: row.account_id, email: row.email, role: row.role }));
  }

  private toOrganisation(row: OrganisationRow): Organisation {
    return {
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      listingIds: this.listingIdsOf(row.id),
      members: this.membersOf(row.id),
    };
  }
}
