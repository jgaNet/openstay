import { clockIso } from '../clock';
import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { emailKey } from '../accounts/accounts';
import { Refusal } from '../errors';
import { Listings } from '../listings/listings';
import { inTransaction } from '../transactions';

const MAX_NAME_LENGTH = 100;

/** The roles a member of an organisation has: a manager does what the host of its listings may, a viewer only reads. */
export const MEMBER_ROLES = ['manager', 'viewer'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** A member of an organisation: its account, the email that account signs in with, and its role. */
export interface Member {
  accountId: string;
  email: string;
  role: MemberRole;
}

/**
 * An organisation as its owner and its members read it: the listings it holds, in the order they were created, and its
 * members, in the order they were added.
 */
export interface Organisation {
  id: string;
  name: string;
  ownerId: string;
  listingIds: string[];
  members: Member[];
}

/** The answer to adding a member: the member as it now stands, and whether it was added now (`false` when its role changed). */
export interface MemberChange {
  member: Member;
  added: boolean;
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

/** Checks a member's role: one of `MEMBER_ROLES`. Returns it. */
export function checkMemberRole(role: string): MemberRole {
  const chosen = MEMBER_ROLES.find(known => known === role);
  if (chosen === undefined) {
    throw new Refusal(422, `the role is one of ${MEMBER_ROLES.join(', ')}`);
  }
  return chosen;
}

/**
 * The organisations hosts keep their listings in, in the database it was given. An organisation is seen by its owner and
 * its members alone: to anyone else it does not exist. Its owner is the only one who moves listings into it, and the only
 * one who brings members in or takes them out.
 */
export class Organisations {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
  ) {}

  /** Creates an organisation owned by the host, and returns its id. */
  async create(ownerId: string, name: string): Promise<string> {
    const checked = checkOrganisationName(name);
    const id = randomUUID();
    await this.database
      .prepare('INSERT INTO organisations (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)')
      .run(id, checked, ownerId, clockIso());
    return id;
  }

  /**
   * The organisation, when the viewer owns it or is one of its members. A 404 when it does not exist or the viewer is
   * neither.
   */
  async get(id: string, viewerId: string): Promise<Organisation> {
    return this.withDetails(await this.visible(id, viewerId));
  }

  /** The organisations the account owns, the most recently created first. */
  async mine(ownerId: string): Promise<Organisation[]> {
    const rows = (await this.database
      .prepare('SELECT id, name, owner_id FROM organisations WHERE owner_id = ? ORDER BY created_at DESC, seq DESC')
      .all(ownerId)) as unknown as Row[];
    return Promise.all(rows.map(row => this.withDetails(row)));
  }

  /**
   * Adds an account to the organisation as a manager or a viewer, found by its email, or changes the role of a member
   * already in it. Only the owner does this: a member is refused (403), anyone else gets a 404. The owner is no member, so
   * its own email is refused (422), and an email with no account is a 404.
   */
  async addMember(id: string, callerId: string, email: string, role: string): Promise<MemberChange> {
    return inTransaction(this.database, async () => {
      const row = await this.visible(id, callerId);
      this.checkOwner(row, callerId);
      const chosen = checkMemberRole(role);
      const account = (await this.database
        .prepare('SELECT id, email FROM accounts WHERE email_key = ?')
        .get(emailKey(email))) as unknown as { id: string; email: string } | undefined;
      if (account === undefined) {
        throw new Refusal(404, 'there is no account with this email');
      }
      if (account.id === row.owner_id) {
        throw new Refusal(422, 'the owner of an organisation is not one of its members');
      }
      const current = (await this.database
        .prepare('SELECT role FROM organisation_members WHERE organisation_id = ? AND account_id = ?')
        .get(id, account.id)) as unknown as { role: MemberRole } | undefined;
      if (current === undefined) {
        await this.database
          .prepare('INSERT INTO organisation_members (organisation_id, account_id, role, added_at) VALUES (?, ?, ?, ?)')
          .run(id, account.id, chosen, clockIso());
      } else {
        await this.database
          .prepare('UPDATE organisation_members SET role = ? WHERE organisation_id = ? AND account_id = ?')
          .run(chosen, id, account.id);
      }
      return {
        member: { accountId: account.id, email: account.email, role: chosen },
        added: current === undefined,
      };
    });
  }

  /**
   * Takes a member out of the organisation: it loses what its role gave it at once. Only the owner does this, as for
   * `addMember`. A member not in the organisation is a 404.
   */
  async removeMember(id: string, callerId: string, accountId: string): Promise<string> {
    return inTransaction(this.database, async () => {
      this.checkOwner(await this.visible(id, callerId), callerId);
      const removed = await this.database
        .prepare('DELETE FROM organisation_members WHERE organisation_id = ? AND account_id = ?')
        .run(id, accountId);
      if (Number(removed.changes) === 0) {
        throw new Refusal(404, 'there is no such member');
      }
      return accountId;
    });
  }

  /**
   * Moves a listing its host owns into an organisation its host owns. A listing already in an organisation is refused
   * (409), and so is an archived one, which changes no more. The listing stays its host's listing.
   */
  async moveListing(
    listingId: string,
    hostId: string,
    organisationId: string,
  ): Promise<{ id: string; organisationId: string }> {
    await inTransaction(this.database, async () => {
      const listing = await this.listings.owned(listingId, hostId);
      await this.owned(organisationId, hostId);
      if (listing.status === 'archived') {
        throw new Refusal(409, 'an archived listing cannot be changed');
      }
      if (listing.organisationId !== null) {
        throw new Refusal(409, 'the listing already belongs to an organisation');
      }
      await this.database
        .prepare('UPDATE listings SET organisation_id = ? WHERE id = ?')
        .run(organisationId, listingId);
    });
    return { id: listingId, organisationId };
  }

  /** The organisation, when the account owns it. A 404 when it does not exist or belongs to someone else. */
  private async owned(id: string, ownerId: string): Promise<Row> {
    const row = (await this.database
      .prepare('SELECT id, name, owner_id FROM organisations WHERE id = ? AND owner_id = ?')
      .get(id, ownerId)) as unknown as Row | undefined;
    if (row === undefined) {
      throw new Refusal(404, 'there is no such organisation');
    }
    return row;
  }

  /** The organisation, when the viewer owns it or is one of its members. A 404 when it is neither, or does not exist. */
  private async visible(id: string, viewerId: string): Promise<Row> {
    const row = (await this.database
      .prepare('SELECT id, name, owner_id FROM organisations WHERE id = ?')
      .get(id)) as unknown as Row | undefined;
    if (row === undefined || (row.owner_id !== viewerId && !(await this.isMember(id, viewerId)))) {
      throw new Refusal(404, 'there is no such organisation');
    }
    return row;
  }

  private async isMember(id: string, accountId: string): Promise<boolean> {
    const row = await this.database
      .prepare('SELECT 1 AS found FROM organisation_members WHERE organisation_id = ? AND account_id = ?')
      .get(id, accountId);
    return row !== undefined;
  }

  /** Refuses (403) a viewer who sees the organisation but does not own it: only the owner changes its members. */
  private checkOwner(row: Row, callerId: string): void {
    if (row.owner_id !== callerId) {
      throw new Refusal(403, 'only the owner of an organisation adds or removes its members');
    }
  }

  private async withDetails(row: Row): Promise<Organisation> {
    const listed = (await this.database
      .prepare('SELECT id FROM listings WHERE organisation_id = ? ORDER BY created_at, seq')
      .all(row.id)) as unknown as { id: string }[];
    const members = (await this.database
      .prepare(
        `SELECT m.account_id, a.email, m.role FROM organisation_members m
           JOIN accounts a ON a.id = m.account_id
          WHERE m.organisation_id = ?
          ORDER BY m.added_at, m.seq`,
      )
      .all(row.id)) as unknown as { account_id: string; email: string; role: MemberRole }[];
    return {
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      listingIds: listed.map(listing => listing.id),
      members: members.map(member => ({ accountId: member.account_id, email: member.email, role: member.role })),
    };
  }
}
