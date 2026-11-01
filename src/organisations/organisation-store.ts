import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../database';
import type { Organisation } from './organisation';

interface OrganisationRow {
  id: string;
  owner_id: string;
  name: string;
}

/** Reads and writes organisations, and the organisation each listing belongs to. */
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

  /** The listings in an organisation, the most recently created first. */
  private listingIdsOf(organisationId: string): string[] {
    const rows = this.db
      .prepare('SELECT id FROM listings WHERE organisation_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(organisationId) as unknown as { id: string }[];
    return rows.map(row => row.id);
  }

  private toOrganisation(row: OrganisationRow): Organisation {
    return { id: row.id, name: row.name, ownerId: row.owner_id, listingIds: this.listingIdsOf(row.id) };
  }
}
