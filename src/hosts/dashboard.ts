import type { DatabaseSync } from 'node:sqlite';
import type { Account } from '../accounts/accounts';
import { HttpError } from '../http';
import { parseCalendarRange } from '../listings/calendar';
import { releaseLapsedBookings } from '../bookings/lapse';

/** How much of a listing's calendar is taken, over a range of nights. See `Dashboard.occupancy`. */
export interface Occupancy {
  listingId: string;
  /** The nights of the range the listing could be booked: the nights not blocked by its host. */
  availableNights: number;
  /** The available nights that confirmed bookings take. */
  bookedNights: number;
  /** `bookedNights` as a whole percentage of `availableNights`, rounded down; 0 when there are no available nights. */
  occupancy: number;
}

/** The host's view of the listings they host, across all of them. */
export class Dashboard {
  constructor(private readonly database: DatabaseSync) {}

  /**
   * The occupancy of each listing the signed-in host hosts, whatever its state, over the range the query names
   * (`from` up to the night before `to`), ordered by listing id. A night counts as available unless the host blocked it;
   * a night counts as booked when a confirmed booking holds it and it is available. Requests waiting for their host and
   * cancelled bookings take no night. An account that is not a host is `403`; a range that is not one is `400`.
   */
  occupancy(actor: Account, query: Record<string, unknown>): Occupancy[] {
    if (!actor.roles.includes('host')) {
      throw new HttpError(403, 'only a host has listings to see');
    }
    const range = parseCalendarRange(query);
    releaseLapsedBookings(this.database);
    const rows = this.database
      .prepare(
        `SELECT l.id AS listing_id,
           (SELECT COUNT(*) FROM blocked_nights AS blocked
             WHERE blocked.listing_id = l.id AND blocked.night >= ? AND blocked.night < ?) AS blocked,
           (SELECT COUNT(*) FROM booked_nights AS booked
              JOIN bookings AS b ON b.id = booked.booking_id
             WHERE booked.listing_id = l.id AND booked.night >= ? AND booked.night < ?
               AND b.status = 'confirmed'
               AND NOT EXISTS (SELECT 1 FROM blocked_nights AS blocked
                                WHERE blocked.listing_id = booked.listing_id AND blocked.night = booked.night)) AS booked
           FROM listings AS l
          WHERE l.host_id = ?
          ORDER BY l.id`,
      )
      .all(range.from, range.to, range.from, range.to, actor.id) as {
      listing_id: string;
      blocked: number;
      booked: number;
    }[];
    return rows.map(row => {
      const availableNights = range.nights - row.blocked;
      return {
        listingId: row.listing_id,
        availableNights,
        bookedNights: row.booked,
        occupancy: availableNights === 0 ? 0 : Math.floor((row.booked * 100) / availableNights),
      };
    });
  }
}
