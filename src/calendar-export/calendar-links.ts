import { randomBytes } from 'node:crypto';
import type { Database } from '../database';
import { Refusal } from '../errors';
import type { Listings } from '../listings/listings';

/**
 * A new secret for a listing's calendar address: 64 letters and digits (hex), from the system's random source. It is at least 32
 * characters, and it cannot contain a listing's id, which has hyphens.
 */
export function newCalendarSecret(): string {
  return randomBytes(32).toString('hex');
}

/**
 * The secret calendar addresses of listings (request 95), in the database it was given. Each listing has one: it is made with the
 * listing, and a listing made before the address was kept got one when the database was prepared. Reading it stores nothing. Only
 * the listing's host and the managers of its organisation read or replace it; anyone else gets a 404, as does a listing that does
 * not exist. Replacing the secret makes the old address answer nothing at once.
 */
export class CalendarLinks {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
  ) {}

  /** The secret of a listing, for its host or a manager of its organisation. */
  async secretOf(listingId: string, accountId: string): Promise<string> {
    await this.mayManage(listingId, accountId);
    const row = (await this.database
      .prepare('SELECT secret FROM calendar_links WHERE listing_id = ?')
      .get(listingId)) as unknown as { secret: string } | undefined;
    if (row === undefined) {
      throw new Refusal(404, 'there is no such listing');
    }
    return row.secret;
  }

  /** Replaces the secret of a listing, for its host or a manager of its organisation, and answers the new one. */
  async rotate(listingId: string, accountId: string): Promise<string> {
    await this.mayManage(listingId, accountId);
    const secret = newCalendarSecret();
    const changed = await this.database
      .prepare('UPDATE calendar_links SET secret = ? WHERE listing_id = ?')
      .run(secret, listingId);
    if (Number(changed.changes) === 0) {
      throw new Refusal(404, 'there is no such listing');
    }
    return secret;
  }

  /** The listing a secret belongs to, or `undefined` when no listing has it now (a replaced secret belongs to none). */
  async listingOf(secret: string): Promise<string | undefined> {
    const row = (await this.database
      .prepare('SELECT listing_id FROM calendar_links WHERE secret = ?')
      .get(secret)) as unknown as { listing_id: string } | undefined;
    return row?.listing_id;
  }

  private async mayManage(listingId: string, accountId: string): Promise<void> {
    const standing = await this.listings.standingOn(listingId, accountId);
    if (standing !== 'host' && standing !== 'manager') {
      throw new Refusal(404, 'there is no such listing');
    }
  }
}
