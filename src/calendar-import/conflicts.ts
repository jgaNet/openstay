import { randomUUID } from 'node:crypto';
import { clockIso } from '../clock';
import type { Database } from '../database';
import { Refusal } from '../errors';
import type { Listings } from '../listings/listings';
import { calendarConflictNotice, languageOf, type Notice, Notices } from '../notices/notices';
import { inTransaction } from '../transactions';

/** A conflict as it is answered (request 97): a booking, and an event of an outside calendar that shares a night with it. */
export interface CalendarConflict {
  bookingId: string;
  url: string;
  uid: string;
  from: string;
  to: string;
}

interface ListedRow {
  booking_id: string;
  url: string;
  uid: string;
  first_night: string;
  end_night: string;
}

interface FoundRow {
  listing_id: string;
  url: string;
  uid: string;
  first_night: string;
  end_night: string;
  booking_id: string;
  host_id: string;
}

/**
 * The conflicts of imported calendars (request 97): an imported event that shares at least one night with a confirmed booking of
 * its listing. Nothing about the booking changes; the event blocks none of the shared nights (see `imported_exclusions`).
 *
 * The sweep records a conflict the first time it sees one, with the one notice to the host of the listing, in the same transaction,
 * and never again for the same calendar address, UID and booking: not when the event moves, nor when it leaves the booking's nights
 * and comes back. A read lists the recorded conflicts that still hold: the booking is still confirmed and the event still shares a
 * night with it. So a request accepted later is listed from the next sweep, and a conflict ends at once when it stops holding.
 */
export class CalendarConflicts {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
    private readonly notices: Notices,
  ) {}

  /**
   * The conflicts of a listing as they are now, in the order of the booking's check-in, then UID. For its host and the members of its
   * organisation (request 24) only: anyone else, signed in or not, is answered as if there were no such listing.
   */
  async of(listingId: string, accountId: string): Promise<CalendarConflict[]> {
    if ((await this.listings.standingOn(listingId, accountId)) === undefined) {
      throw new Refusal(404, 'there is no such listing');
    }
    const rows = (await this.database
      .prepare(
        `SELECT c.booking_id, c.url, c.uid, e.first_night, e.end_night
           FROM calendar_conflicts c
           JOIN bookings k ON k.id = c.booking_id AND k.status = 'confirmed'
           JOIN imported_events e ON e.listing_id = c.listing_id AND e.url = c.url AND e.uid = c.uid
          WHERE c.listing_id = ?
            AND EXISTS (
              SELECT 1 FROM booked_nights b
               WHERE b.booking_id = c.booking_id AND b.listing_id = c.listing_id
                 AND b.night >= e.first_night AND b.night < e.end_night)
          ORDER BY k.check_in, c.uid, c.url, e.first_night`,
      )
      .all(listingId)) as unknown as ListedRow[];
    return rows.map(row => ({
      bookingId: row.booking_id,
      url: row.url,
      uid: row.uid,
      from: row.first_night,
      to: row.end_night,
    }));
  }

  /**
   * The part of a sweep that follows the fetches (request 97), in one transaction: the nights the live bookings keep are stored as
   * they stand now (`imported_exclusions`), so that the events block the other nights only; then each event that shares a night with
   * a confirmed booking is recorded for it, once, with its notice when a notification service is configured. The notices are sent
   * once the transaction has committed, and kept until accepted, so a crash loses none.
   */
  async refresh(): Promise<void> {
    const now = clockIso();
    const fresh: Notice[] = [];
    await inTransaction(this.database, async () => {
      await this.database.prepare('DELETE FROM imported_exclusions').run();
      await this.database
        .prepare(
          `INSERT INTO imported_exclusions (listing_id, night)
           SELECT b.listing_id, b.night FROM booked_nights b JOIN bookings k ON k.id = b.booking_id
            WHERE b.listing_id IN (SELECT listing_id FROM imported_calendars)
              AND b.night >= ?
              AND (k.status = 'confirmed' OR (k.status = 'requested' AND k.expires_at > ?))`,
        )
        .run(now.slice(0, 10), now);

      const found = (await this.database
        .prepare(
          `SELECT DISTINCT ON (e.listing_id, e.url, e.uid, k.id)
                  e.listing_id, e.url, e.uid, e.first_night, e.end_night, k.id AS booking_id, l.host_id
             FROM imported_events e
             JOIN listings l ON l.id = e.listing_id
             JOIN booked_nights b ON b.listing_id = e.listing_id AND b.night >= e.first_night AND b.night < e.end_night
             JOIN bookings k ON k.id = b.booking_id AND k.status = 'confirmed'
            ORDER BY e.listing_id, e.url, e.uid, k.id, e.first_night`,
        )
        .all()) as unknown as FoundRow[];
      for (const row of found) {
        const id = randomUUID();
        const lang = await languageOf(this.database, row.host_id);
        const noticed = this.notices.configured;
        const recorded = await this.database
          .prepare(
            `INSERT INTO calendar_conflicts
               (id, listing_id, url, uid, booking_id, host_id, first_night, end_night, lang, noticed, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (listing_id, url, uid, booking_id) DO NOTHING`,
          )
          .run(
            id,
            row.listing_id,
            row.url,
            row.uid,
            row.booking_id,
            row.host_id,
            row.first_night,
            row.end_night,
            lang,
            noticed,
            now,
          );
        if (recorded.changes === 1 && noticed) {
          fresh.push(
            calendarConflictNotice(
              id,
              {
                hostId: row.host_id,
                listingId: row.listing_id,
                bookingId: row.booking_id,
                url: row.url,
                uid: row.uid,
                from: row.first_night,
                to: row.end_night,
              },
              lang,
            ),
          );
        }
      }
    });
    for (const notice of fresh) {
      await this.notices.deliver(notice);
    }
  }
}
