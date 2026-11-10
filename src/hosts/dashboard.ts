import type { Database } from '../database';
import { clockIso } from '../clock';
import { Booking, Bookings } from '../bookings/bookings';
import { checkRange, nightsOf, NightRange } from '../listings/calendar';

/**
 * The occupancy of one listing over a range of nights: how many of its nights could be booked (the nights not blocked),
 * how many of those confirmed bookings take, and that second as a whole percentage of the first, rounded down (0 when
 * no night could be booked).
 */
export interface Occupancy {
  listingId: string;
  availableNights: number;
  bookedNights: number;
  occupancy: number;
}

/**
 * The host's view of its places together: the bookings of all its listings over a range of nights, and the occupancy of
 * each of its listings. A host sees its own listings only, whatever their state.
 */
export class HostDashboard {
  constructor(
    private readonly database: Database,
    private readonly bookings: Bookings,
  ) {}

  /**
   * The requested and confirmed bookings of the host's listings whose stay shares a night with the range, ordered by
   * check-in date, then listing id, then booking id. The range is checked (a 400 when it is not a valid query).
   */
  async bookingsBetween(hostId: string, input: NightRange): Promise<Booking[]> {
    return this.bookings.hostedBetween(hostId, checkRange(input, 400));
  }

  /**
   * The occupancy of each listing the host owns, whatever its state, over the range, ordered by listing id. A night counts
   * as available unless the host blocked it; it counts as booked when a confirmed booking takes it. Requests, holds and
   * cancelled or declined stays take no night here. The range is checked (a 400 when it is not a valid query).
   */
  async occupancy(hostId: string, input: NightRange): Promise<Occupancy[]> {
    const range = checkRange(input, 400);
    const nights = nightsOf(range).length;
    const rows = (await this.database
      .prepare(
        `SELECT l.id AS listing_id,
           (SELECT COUNT(*) FROM blocked_nights n
             WHERE n.listing_id = l.id AND n.night >= ? AND n.night < ?) AS blocked,
           (SELECT COUNT(*) FROM booked_nights n JOIN bookings k ON k.id = n.booking_id
             WHERE n.listing_id = l.id AND n.night >= ? AND n.night < ? AND k.id IN (SELECT id FROM live_confirmed(?))
               AND NOT EXISTS (SELECT 1 FROM blocked_nights b WHERE b.listing_id = n.listing_id AND b.night = n.night)
           ) AS booked
         FROM listings l
         WHERE l.host_id = ?
         ORDER BY l.id ASC`,
      )
      .all(range.from, range.to, range.from, range.to, clockIso(), hostId)) as unknown as {
      listing_id: string;
      blocked: number;
      booked: number;
    }[];
    return rows.map(row => {
      const availableNights = nights - row.blocked;
      const occupancy = availableNights === 0 ? 0 : Math.floor((row.booked * 100) / availableNights);
      return { listingId: row.listing_id, availableNights, bookedNights: row.booked, occupancy };
    });
  }
}
