import type { Database } from '../database';
import type { QuoteLine } from '../quotes/quote';
import type { PaidStay } from './tourist-tax';

interface StayRow {
  city: string;
  lines: string;
  refunded: number;
}

/** Reads the stays whose tourist tax a host collected, from the database. */
export class TouristTaxStore {
  constructor(private readonly db: Database) {}

  /**
   * The stays of the bookings `hostId` hosts whose check-in is in `month` (`YYYY-MM`), in no order. Only a stay that was paid
   * through the provider counts: a confirmed or cancelled booking with a payment that succeeded. A lapsed booking does not,
   * even when its late payment succeeded, nor a booking whose payment its host declared, nor one never paid. `refunded` is
   * what the provider has refunded of the booking's payments so far, of either kind, in cents.
   */
  async paidStaysIn(hostId: string, month: string): Promise<PaidStay[]> {
    const rows = await this.db.all<StayRow>(
      `SELECT listings.city AS city, bookings.lines AS lines,
           COALESCE((SELECT SUM(refunds.amount) FROM refunds
             WHERE refunds.booking_id = bookings.id AND refunds.status = 'succeeded'), 0) AS refunded
         FROM bookings JOIN listings ON listings.id = bookings.listing_id
         WHERE bookings.host_id = $1 AND substr(bookings.check_in, 1, 7) = $2
           AND bookings.status IN ('confirmed', 'cancelled')
           AND EXISTS (SELECT 1 FROM payments WHERE payments.booking_id = bookings.id AND payments.status = 'succeeded')`,
      [hostId, month],
    );
    return rows.map(row => ({
      city: row.city,
      lines: JSON.parse(row.lines) as QuoteLine[],
      refunded: row.refunded,
    }));
  }
}
