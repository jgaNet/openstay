import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Account } from '../accounts/accounts';
import { normalizeEmail } from '../accounts/accounts';
import { inWriteTransaction } from '../database';
import { requireObject, requireString } from '../fields';
import { HttpError } from '../http';
import type { Listing, Listings } from '../listings/listings';

const MAX_NAME_LENGTH = 100;

/** The roles an owner gives a member: a `manager` acts on the organisation's listings, a `viewer` only reads them. */
export const MEMBER_ROLES = ['manager', 'viewer'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** A member of an organisation, as its owner and its members read it. */
export interface Member {
  accountId: string;
  email: string;
  role: MemberRole;
}

/**
 * An organisation as its owner and its members read it: the listings it holds, the most recently created first, and its
 * members, the first added first.
 */
export interface Organisation {
  id: string;
  name: string;
  ownerId: string;
  listingIds: string[];
  members: Member[];
}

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
 * owner moves listings into it and changes its members. Its members read it; a manager acts on its listings as their
 * host does, and a viewer only reads them (see `accessToListing`). A listing belongs to one organisation at most, and
 * stays its host's listing.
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

  /**
   * The organisation, for its owner and its members. Anyone else, and an organisation that does not exist, is `404`.
   */
  read(actor: Account, id: string): Organisation {
    const organisation = this.visibleTo(actor, id);
    if (organisation === undefined) {
      throw new HttpError(404, 'no such organisation');
    }
    return this.toOrganisation(organisation);
  }

  /**
   * Adds `email`'s account to the organisation as `role` (`manager` or `viewer`, in the body), or changes its role when it
   * is a member already. Answers the member, and whether it was newly added. Only the owner may: a member is `403`, and
   * an organisation the caller cannot see is `404`. A missing or mistyped field is `400`; a role not allowed, or the owner
   * itself, is `422`; an email no account has is `404`.
   */
  addMember(actor: Account, id: string, body: unknown): { member: Member; added: boolean } {
    return inWriteTransaction(this.database, () => {
      const organisation = this.ownedOrNotFound(actor, id);
      const fields = requireObject(body);
      const email = normalizeEmail(requireString(fields, 'email'));
      const role = requireString(fields, 'role');
      if (!(MEMBER_ROLES as readonly string[]).includes(role)) {
        throw new HttpError(422, `role must be ${MEMBER_ROLES.join(' or ')}`);
      }
      const account = this.database.prepare('SELECT id, email FROM accounts WHERE email = ?').get(email) as
        { id: string; email: string } | undefined;
      if (account === undefined) {
        throw new HttpError(404, 'no account has that email');
      }
      if (account.id === organisation.owner_id) {
        throw new HttpError(422, 'the owner is no member and cannot be added');
      }
      const existing = this.database
        .prepare('SELECT role FROM organisation_members WHERE organisation_id = ? AND account_id = ?')
        .get(id, account.id) as { role: MemberRole } | undefined;
      this.database
        .prepare(
          `INSERT INTO organisation_members (organisation_id, account_id, role, added_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (organisation_id, account_id) DO UPDATE SET role = excluded.role`,
        )
        .run(id, account.id, role, new Date().toISOString());
      return {
        member: { accountId: account.id, email: account.email, role: role as MemberRole },
        added: existing === undefined,
      };
    });
  }

  /**
   * Removes a member from the organisation, at once: what they could do on its listings they can no longer do. Answers
   * the member removed. Only the owner may: a member is `403`, and an organisation the caller cannot see is `404`. An
   * account that is not a member, the owner included, is `404`.
   */
  removeMember(actor: Account, id: string, accountId: string): Member {
    return inWriteTransaction(this.database, () => {
      this.ownedOrNotFound(actor, id);
      const member = this.database
        .prepare(
          `SELECT m.account_id, a.email, m.role FROM organisation_members AS m
             JOIN accounts AS a ON a.id = m.account_id
            WHERE m.organisation_id = ? AND m.account_id = ?`,
        )
        .get(id, accountId) as MemberRow | undefined;
      if (member === undefined) {
        throw new HttpError(404, 'no such member');
      }
      this.database
        .prepare('DELETE FROM organisation_members WHERE organisation_id = ? AND account_id = ?')
        .run(id, accountId);
      return toMember(member);
    });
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

  /** The organisation the owner owns. One they do not own is `403` when they are a member of it, and `404` otherwise. */
  private ownedOrNotFound(actor: Account, id: string): OrganisationRow {
    const organisation = this.ownedBy(actor, id);
    if (organisation !== undefined) {
      return organisation;
    }
    if (this.visibleTo(actor, id) !== undefined) {
      throw new HttpError(403, 'only its owner can change its members');
    }
    throw new HttpError(404, 'no such organisation');
  }

  private ownedBy(actor: Account, id: string): OrganisationRow | undefined {
    return this.database
      .prepare('SELECT id, owner_id, name FROM organisations WHERE id = ? AND owner_id = ?')
      .get(id, actor.id) as unknown as OrganisationRow | undefined;
  }

  /** The organisation as its owner or one of its members sees it, or `undefined` for anyone else. */
  private visibleTo(actor: Account, id: string): OrganisationRow | undefined {
    return this.database
      .prepare(
        `SELECT id, owner_id, name FROM organisations AS o
          WHERE o.id = ? AND (o.owner_id = ? OR EXISTS (
            SELECT 1 FROM organisation_members AS m WHERE m.organisation_id = o.id AND m.account_id = ?))`,
      )
      .get(id, actor.id, actor.id) as unknown as OrganisationRow | undefined;
  }

  private toOrganisation(row: OrganisationRow): Organisation {
    const listingRows = this.database
      .prepare('SELECT id FROM listings WHERE organisation_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(row.id) as unknown as { id: string }[];
    const memberRows = this.database
      .prepare(
        `SELECT m.account_id, a.email, m.role FROM organisation_members AS m
           JOIN accounts AS a ON a.id = m.account_id
          WHERE m.organisation_id = ?
          ORDER BY m.added_at, m.rowid`,
      )
      .all(row.id) as unknown as MemberRow[];
    return {
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      listingIds: listingRows.map(listing => listing.id),
      members: memberRows.map(toMember),
    };
  }
}

function toMember(row: MemberRow): Member {
  return { accountId: row.account_id, email: row.email, role: row.role };
}
