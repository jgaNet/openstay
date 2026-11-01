import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Account } from '../accounts/accounts';
import { inWriteTransaction } from '../database';
import { requireObject, requireString } from '../fields';
import { HttpError } from '../http';
import type { Listing, Listings } from '../listings/listings';

const MAX_NAME_LENGTH = 100;

/** An organisation as its owner reads it: the listings it holds, the most recently created first. */
export interface Organisation {
  id: string;
  name: string;
  ownerId: string;
  listingIds: string[];
}

interface OrganisationRow {
  id: string;
  owner_id: string;
  name: string;
}

/**
 * Checks an organisation's name: a string of 1 to 100 characters once its surrounding spaces are gone, and not only
 * spaces. A missing or mistyped name is `400`; a name not allowed is `422`. The name is kept trimmed.
 */
export function parseOrganisationName(body: unknown): string {
  const name = requireString(requireObject(body), 'name').trim();
  const length = [...name].length;
  if (length < 1 || length > MAX_NAME_LENGTH) {
    throw new HttpError(422, `name must have 1 to ${MAX_NAME_LENGTH} characters, not only spaces`);
  }
  return name;
}

/**
 * The organisations hosts keep their listings in. An organisation is owned by the host who created it, and only its
 * owner reads it or moves listings into it. A listing belongs to one organisation at most, and stays its host's listing.
 */
export class Organisations {
  constructor(
    private readonly database: DatabaseSync,
    private readonly listings: Listings,
  ) {}

  /** Creates an organisation owned by `actor` and returns its id. Only a host may: anyone else is `403`. */
  create(actor: Account, body: unknown): string {
    if (!actor.roles.includes('host')) {
      throw new HttpError(403, 'only a host can create an organisation');
    }
    const name = parseOrganisationName(body);
    const id = randomUUID();
    this.database
      .prepare('INSERT INTO organisations (id, owner_id, name, created_at) VALUES (?, ?, ?, ?)')
      .run(id, actor.id, name, new Date().toISOString());
    return id;
  }

  /** The organisation, for its owner. Anyone else, and an organisation that does not exist, is `404`. */
  read(actor: Account, id: string): Organisation {
    const organisation = this.ownedBy(actor, id);
    if (organisation === undefined) {
      throw new HttpError(404, 'no such organisation');
    }
    return this.toOrganisation(organisation);
  }

  /** The organisations `actor` owns, the most recently created first. Only a host has any: anyone else is `403`. */
  listMine(actor: Account): Organisation[] {
    if (!actor.roles.includes('host')) {
      throw new HttpError(403, 'only a host has organisations');
    }
    const rows = this.database
      .prepare('SELECT id, owner_id, name FROM organisations WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(actor.id) as unknown as OrganisationRow[];
    return rows.map(row => this.toOrganisation(row));
  }

  /**
   * Moves a listing into an organisation, which `organisationId` in the body names. Only the listing's host may, and
   * only the organisation's owner may place listings in it: a listing the caller cannot see is `404`; one they are not
   * the host of is `403`; an organisation they do not own is `404`. A listing that is archived, or already in an
   * organisation (even this one), is `409`. Answers the listing, as it now is.
   */
  moveListing(actor: Account, listingId: string, body: unknown): Listing {
    return inWriteTransaction(this.database, () => {
      const listing = this.listings.findVisible(listingId, actor);
      if (listing === undefined) {
        throw new HttpError(404, 'no such listing');
      }
      if (listing.hostId !== actor.id) {
        throw new HttpError(403, 'only its host can change a listing');
      }
      const organisationId = requireString(requireObject(body), 'organisationId');
      if (this.ownedBy(actor, organisationId) === undefined) {
        throw new HttpError(404, 'no such organisation');
      }
      if (listing.status === 'archived') {
        throw new HttpError(409, 'cannot move: the listing is archived');
      }
      if (listing.organisationId !== null) {
        throw new HttpError(409, 'cannot move: the listing is already in an organisation');
      }
      this.database.prepare('UPDATE listings SET organisation_id = ? WHERE id = ?').run(organisationId, listingId);
      return this.listings.find(listingId)!;
    });
  }

  private ownedBy(actor: Account, id: string): OrganisationRow | undefined {
    return this.database
      .prepare('SELECT id, owner_id, name FROM organisations WHERE id = ? AND owner_id = ?')
      .get(id, actor.id) as unknown as OrganisationRow | undefined;
  }

  private toOrganisation(row: OrganisationRow): Organisation {
    const listingRows = this.database
      .prepare('SELECT id FROM listings WHERE organisation_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(row.id) as unknown as { id: string }[];
    return {
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      listingIds: listingRows.map(listing => listing.id),
    };
  }
}
