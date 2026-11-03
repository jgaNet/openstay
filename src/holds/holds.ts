import { randomUUID } from 'node:crypto';
import type { Account } from '../accounts/accounts';
import { Database, inWriteTransaction } from '../database';
import { todayAsDay } from '../dates';
import { HttpError } from '../http';
import { nightsOf } from '../listings/calendar';
import type { Listings } from '../listings/listings';
import { checkStayTerms, parseQuoteRequest } from '../quotes/quotes';
import { secondsFromEnvironment } from '../seconds';
import { releaseExpiredHolds } from './expiry';

export const DEFAULT_HOLD_TTL_SECONDS = 900;

/** The most stays a traveller holds at one time. */
export const MAX_HOLDS_PER_TRAVELLER = 3;

/** PostgreSQL's code for a unique or primary key clash: a night already held. */
const UNIQUE_VIOLATION = '23505';

/**
 * How long a hold lasts, from `HOLD_TTL_SECONDS`. Unset or empty is the default. Anything else that is not a whole
 * number of seconds, 1 or more, stops the application from starting.
 */
export function holdTtlFromEnvironment(value: string | undefined): number {
  return secondsFromEnvironment('HOLD_TTL_SECONDS', value, DEFAULT_HOLD_TTL_SECONDS);
}

/** A hold as the API answers it: a stay its traveller holds until `expiresAt`. */
export interface Hold {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  expiresAt: string;
}

interface HoldRow {
  id: string;
  listing_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  expires_at: string;
}

function toHold(row: HoldRow): Hold {
  return {
    id: row.id,
    listingId: row.listing_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    expiresAt: row.expires_at,
  };
}

/**
 * Ends the holds of `accountId` on a listing that share a night with the stay from `from` up to `to`, as a booking of
 * that stay uses them up. A hold that reaches beyond the stay ends whole: its other nights are free again.
 * Call it inside the transaction that makes the booking.
 */
export async function endHoldsUsedBy(
  database: Database,
  accountId: string,
  listingId: string,
  from: string,
  to: string,
): Promise<void> {
  const used = await database.all<{ id: string }>(
    `SELECT DISTINCT h.id FROM holds AS h
       JOIN held_nights AS n ON n.hold_id = h.id
      WHERE h.account_id = ? AND h.listing_id = ? AND n.night >= ? AND n.night < ?`,
    [accountId, listingId, from, to],
  );
  for (const { id } of used) {
    await database.run('DELETE FROM held_nights WHERE hold_id = ?', [id]);
    await database.run('DELETE FROM holds WHERE id = ?', [id]);
  }
}

/**
 * The holds the application keeps: a signed-in traveller holds the nights of a published listing for a time, and
 * nobody else can take them meanwhile. Holding and releasing run in one transaction that takes the database's write
 * lock, as a booking does, so two holds of the same night are never both made.
 */
export class Holds {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
    /** How long a hold lasts before its nights are free again. */
    private readonly ttlSeconds: number = DEFAULT_HOLD_TTL_SECONDS,
  ) {}

  /**
   * Holds a stay of a listing for the signed-in account, and returns the hold's id. A hold is refused for what a quote is
   * refused for: a stay the listing does not take is `422`; a listing the account cannot see is `404`, and a host asking
   * about their own listing is `403`; a night that is blocked, booked, or held by anyone (this account included) is `409`.
   * A traveller holds at most `MAX_HOLDS_PER_TRAVELLER` stays at a time: a further one is `409`. A missing or mistyped
   * field is `400`.
   */
  async create(actor: Account, body: unknown): Promise<string> {
    const today = todayAsDay();
    const request = parseQuoteRequest(body, today);
    const listing = await this.listings.findVisible(request.listingId, actor);
    if (listing === undefined) {
      throw new HttpError(404, 'no such listing');
    }
    if (listing.hostId === actor.id) {
      throw new HttpError(403, 'a host cannot hold nights on their own listing');
    }
    checkStayTerms(listing, request, today);

    return this.inTransaction(async () => {
      await releaseExpiredHolds(this.database);
      if (await this.listings.hasUnavailableNight(listing.id, request.checkIn, request.checkOut)) {
        throw new HttpError(409, 'one of the nights cannot be held');
      }
      const held = (await this.database.get<{ count: number }>(
        'SELECT COUNT(*) AS count FROM holds WHERE account_id = ?',
        [actor.id],
      ))!;
      if (held.count >= MAX_HOLDS_PER_TRAVELLER) {
        throw new HttpError(409, `a traveller holds at most ${MAX_HOLDS_PER_TRAVELLER} stays at a time`);
      }

      const id = randomUUID();
      const createdAt = new Date();
      const expiresAt = new Date(createdAt.getTime() + this.ttlSeconds * 1000);
      await this.database.run(
        `INSERT INTO holds (id, listing_id, account_id, check_in, check_out, guests, nights, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          listing.id,
          actor.id,
          request.checkIn,
          request.checkOut,
          request.guests,
          request.nights,
          expiresAt.toISOString(),
          createdAt.toISOString(),
        ],
      );
      try {
        for (const night of nightsOf({ from: request.checkIn, to: request.checkOut, nights: request.nights })) {
          await this.database.run('INSERT INTO held_nights (listing_id, night, hold_id) VALUES (?, ?, ?)', [
            listing.id,
            night,
            id,
          ]);
        }
      } catch (error) {
        if ((error as { code?: string } | null)?.code === UNIQUE_VIOLATION) {
          throw new HttpError(409, 'one of the nights cannot be held');
        }
        throw error;
      }
      return id;
    });
  }

  /**
   * Releases a hold of the signed-in account: its nights are free again. Only its traveller may, and a hold that is
   * not running (released, used, or lapsed) is not there any more: `404`.
   */
  async release(actor: Account, id: string): Promise<void> {
    await this.inTransaction(async () => {
      await releaseExpiredHolds(this.database);
      const row = await this.database.get('SELECT id FROM holds WHERE id = ? AND account_id = ?', [id, actor.id]);
      if (row === undefined) {
        throw new HttpError(404, 'no such hold');
      }
      await this.database.run('DELETE FROM held_nights WHERE hold_id = ?', [id]);
      await this.database.run('DELETE FROM holds WHERE id = ?', [id]);
    });
  }

  /** The holds of the signed-in account that are still running, the most recently made first. */
  async listMine(actor: Account): Promise<Hold[]> {
    await releaseExpiredHolds(this.database);
    const rows = await this.database.all<HoldRow>(
      'SELECT * FROM holds WHERE account_id = ? ORDER BY created_at DESC, seq DESC',
      [actor.id],
    );
    return rows.map(toHold);
  }

  /** Runs `work` as one transaction that holds the write lock from its start. Any refusal rolls it back. */
  private inTransaction<T>(work: () => Promise<T>): Promise<T> {
    return inWriteTransaction(this.database, work);
  }
}
