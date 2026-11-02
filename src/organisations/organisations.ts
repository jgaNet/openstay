import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Refusal } from '../errors';
import { Listings } from '../listings/listings';
import { inTransaction } from '../transactions';

const MAX_NAME_LENGTH = 100;

/** An organisation as its owner reads it: the listings it holds, in the order they were created. */
export interface Organisation {
  id: string;
  name: string;
  ownerId: string;
  listingIds: string[];
}

interface Row {
  id: string;
  name: string;
  owner_id: string;
}

/** Checks an organisation's name: from 1 to 100 characters, not only spaces. Returns it trimmed. */
export function checkOrganisationName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0 || [...trimmed].length > MAX_NAME_LENGTH) {
    throw new Refusal(422, `the name has from 1 to ${MAX_NAME_LENGTH} characters`);
  }
  return trimmed;
}

/**
 * The organisations hosts keep their listings in, in the database it was given. An organisation is seen by its owner
 * alone: to anyone else it does not exist. Its owner is the only one who moves listings into it.
 */
export class Organisations {
  constructor(
    private readonly database: DatabaseSync,
    private readonly listings: Listings,
  ) {}

  /** Creates an organisation owned by the host, and returns its id. */
  create(ownerId: string, name: string): string {
    const checked = checkOrganisationName(name);
    const id = randomUUID();
    this.database
      .prepare('INSERT INTO organisations (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)')
      .run(id, checked, ownerId, new Date().toISOString());
    return id;
  }

  /** The organisation, when the viewer owns it. A 404 when it does not exist or belongs to someone else. */
  get(id: string, viewerId: string): Organisation {
    return this.owned(id, viewerId);
  }

  /** The organisations the account owns, the most recently created first. */
  mine(ownerId: string): Organisation[] {
    const rows = this.database
      .prepare('SELECT id, name, owner_id FROM organisations WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(ownerId) as unknown as Row[];
    return rows.map(row => this.withListings(row));
  }

  /**
   * Moves a listing its host owns into an organisation its host owns. A listing already in an organisation is refused
   * (409), and so is an archived one, which changes no more. The listing stays its host's listing.
   */
  moveListing(listingId: string, hostId: string, organisationId: string): { id: string; organisationId: string } {
    inTransaction(
      this.database,
      () => {
        const listing = this.listings.owned(listingId, hostId);
        this.owned(organisationId, hostId);
        if (listing.status === 'archived') {
          throw new Refusal(409, 'an archived listing cannot be changed');
        }
        if (listing.organisationId !== null) {
          throw new Refusal(409, 'the listing already belongs to an organisation');
        }
        this.database.prepare('UPDATE listings SET organisation_id = ? WHERE id = ?').run(organisationId, listingId);
      },
      'IMMEDIATE',
    );
    return { id: listingId, organisationId };
  }

  private owned(id: string, viewerId: string): Organisation {
    const row = this.database
      .prepare('SELECT id, name, owner_id FROM organisations WHERE id = ? AND owner_id = ?')
      .get(id, viewerId) as unknown as Row | undefined;
    if (row === undefined) {
      throw new Refusal(404, 'there is no such organisation');
    }
    return this.withListings(row);
  }

  private withListings(row: Row): Organisation {
    const listed = this.database
      .prepare('SELECT id FROM listings WHERE organisation_id = ? ORDER BY created_at, rowid')
      .all(row.id) as unknown as { id: string }[];
    return {
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      listingIds: listed.map(listing => listing.id),
    };
  }
}
