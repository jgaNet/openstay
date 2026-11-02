import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Refusal } from '../errors';
import { checkRange, nightsOf, NightRange } from '../listings/calendar';
import { Listings } from '../listings/listings';
import { priceStay } from '../quotes/quotes';
import { inTransaction } from '../transactions';
import { expireHolds } from './expiry';

/** The seconds a hold keeps its nights until the application says otherwise: 15 minutes. */
export const DEFAULT_HOLD_TTL_SECONDS = 900;

/** The most stays a traveller may hold at a time. */
export const MAX_HELD_STAYS = 3;

/** Checks how long a hold lasts: a whole number of seconds, at least 1. Returns it. */
export function checkHoldTtl(seconds: number): number {
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new Error('HOLD_TTL_SECONDS is a whole number of seconds, at least 1');
  }
  return seconds;
}

/** What a traveller asks a hold for: a stay of a listing, for a number of guests. */
export interface HoldInput {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}

/** A hold as its traveller reads it: the stay it holds, and when it ends unless it is used or released first. */
export interface Hold {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  expiresAt: string;
}

interface Row {
  id: string;
  listing_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  expires_at: string;
}

/**
 * Uses up the holds of a traveller on a listing that share a night with `range`: each such hold is removed with its
 * nights, so they are free for everyone else from then on. A traveller who books or changes a stay to nights they hold
 * uses the hold up. Call it inside the transaction that makes the booking, after the booking's nights are written.
 */
export function useUpHolds(database: DatabaseSync, travellerId: string, listingId: string, range: NightRange): void {
  const used = database
    .prepare(
      `SELECT DISTINCT h.id FROM holds h JOIN held_nights n ON n.hold_id = h.id
        WHERE h.traveller_id = ? AND n.listing_id = ? AND n.night >= ? AND n.night < ?`,
    )
    .all(travellerId, listingId, range.from, range.to) as unknown as { id: string }[];
  for (const { id } of used) {
    database.prepare('DELETE FROM held_nights WHERE hold_id = ?').run(id);
    database.prepare('DELETE FROM holds WHERE id = ?').run(id);
  }
}

/**
 * The holds the application keeps, in the database it was given. A hold is a stay a traveller asks to keep: for as long
 * as it lasts, its nights are taken for everyone else, and the traveller may quote and book them as usual. A hold is
 * refused for whatever a quote would refuse, and a traveller holds at most `MAX_HELD_STAYS` stays at a time. One night
 * is held by one hold at most, whoever holds it, under a primary key on the listing and the night.
 */
export class Holds {
  constructor(
    private readonly database: DatabaseSync,
    private readonly listings: Listings,
    private readonly ttlSeconds: number = DEFAULT_HOLD_TTL_SECONDS,
  ) {}

  /**
   * Holds the nights of a stay for a traveller and answers the hold's id. Refused as a quote for the same stay would be
   * (see `priceStay`), with the nights taken for everyone, the traveller's own holds included: a night is held once. Also
   * refused (409) when the traveller already holds `MAX_HELD_STAYS` stays. A listing the traveller may not see is a 404,
   * and the host of a listing cannot hold its stay (403).
   */
  create(travellerId: string, input: HoldInput): string {
    return inTransaction(
      this.database,
      () => {
        const now = Date.now();
        expireHolds(this.database, now);
        const range = checkRange({ from: input.checkIn, to: input.checkOut }, 422);
        const listing = this.listings.get(input.listingId, travellerId);
        if (listing.status !== 'published') {
          throw new Refusal(409, 'the listing is not published');
        }
        if (listing.hostId === travellerId) {
          throw new Refusal(403, 'the host of a listing cannot hold its stay');
        }
        priceStay(this.listings, listing, range, input.guests);

        const { count } = this.database
          .prepare('SELECT COUNT(*) AS count FROM holds WHERE traveller_id = ?')
          .get(travellerId) as unknown as { count: number };
        if (count >= MAX_HELD_STAYS) {
          throw new Refusal(409, `a traveller holds at most ${MAX_HELD_STAYS} stays at a time`);
        }

        const id = randomUUID();
        this.database
          .prepare(
            `INSERT INTO holds (id, traveller_id, listing_id, check_in, check_out, guests, created_at, expires_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            id,
            travellerId,
            listing.id,
            range.from,
            range.to,
            input.guests,
            new Date(now).toISOString(),
            new Date(now + this.ttlSeconds * 1000).toISOString(),
          );
        const holdNight = this.database.prepare(
          'INSERT INTO held_nights (listing_id, night, hold_id) VALUES (?, ?, ?)',
        );
        for (const night of nightsOf(range)) {
          holdNight.run(listing.id, night, id);
        }
        return id;
      },
      'IMMEDIATE',
    );
  }

  /**
   * Releases a hold its traveller holds: its nights are free again at once. Anyone else, or a hold that has ended
   * already (released, used, or expired), gets a 404.
   */
  release(id: string, travellerId: string): void {
    inTransaction(
      this.database,
      () => {
        expireHolds(this.database, Date.now());
        const row = this.database
          .prepare('SELECT id FROM holds WHERE id = ? AND traveller_id = ?')
          .get(id, travellerId);
        if (!row) {
          throw new Refusal(404, 'there is no such hold');
        }
        this.database.prepare('DELETE FROM held_nights WHERE hold_id = ?').run(id);
        this.database.prepare('DELETE FROM holds WHERE id = ?').run(id);
      },
      'IMMEDIATE',
    );
  }

  /** The traveller's holds that are still running, the most recently made first. */
  mine(travellerId: string): Hold[] {
    const rows = this.database
      .prepare('SELECT * FROM holds WHERE traveller_id = ? AND expires_at > ? ORDER BY created_at DESC, rowid DESC')
      .all(travellerId, new Date().toISOString()) as unknown as Row[];
    return rows.map(row => ({
      id: row.id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      expiresAt: row.expires_at,
    }));
  }
}
