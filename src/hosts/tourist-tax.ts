import type { DatabaseSync } from 'node:sqlite';
import type { Account } from '../accounts/accounts';
import { amountFor } from '../bookings/cancellation';
import { releaseLapsedBookings } from '../bookings/lapse';
import { queryValue } from '../fields';
import { HttpError } from '../http';
import type { QuoteLine } from '../quotes/quotes';

/** The tourist tax a host collected in one city over a month, in cents. See `HostTouristTax.collected`. */
export interface CityTouristTax {
  city: string;
  collected: number;
}

const MONTH_SHAPE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The month a request names, as `YYYY-MM`. Missing is `400`, and so is a month that is not one. */
function parseMonth(query: Record<string, unknown>): string {
  const month = queryValue(query, 'month');
  if (month === undefined) {
    throw new HttpError(400, 'month is required');
  }
  if (!MONTH_SHAPE.test(month)) {
    throw new HttpError(400, 'month must be YYYY-MM');
  }
  return month;
}

/**
 * The tourist tax a host has collected, for the remitting to its city. Only a booking the provider was paid for counts: a
 * payment the host declared itself does not, nor a booking that is never paid or lapsed. A booking counts in the month its
 * check-in falls in, and its tax is the tourist tax line of its lines. A booking cancelled after payment counts what its
 * refunds did not give back of that tax: the refunds that succeeded are taken off the tax first, because a cancellation
 * gives the tax back before the host's lines. A refund still owed, pending or failed gives nothing back yet.
 */
export class HostTouristTax {
  constructor(private readonly database: DatabaseSync) {}

  /**
   * The tourist tax collected per city over the month the query names (`month=YYYY-MM`), for the listings the signed-in host
   * hosts: the cities in alphabetical order, and only those with something collected. Only a host may read it: anyone else
   * is `403`, and a month that is missing or not `YYYY-MM` is `400`.
   */
  collected(actor: Account, query: Record<string, unknown>): CityTouristTax[] {
    if (!actor.roles.includes('host')) {
      throw new HttpError(403, 'only a host has tourist tax to see');
    }
    const month = parseMonth(query);
    releaseLapsedBookings(this.database);
    const rows = this.database
      .prepare(
        `SELECT l.city AS city, b.status AS status, b.lines_json AS lines_json,
           (SELECT COALESCE(SUM(r.amount), 0) FROM refunds AS r
             WHERE r.booking_id = b.id AND r.status = 'succeeded') AS refunded
           FROM bookings AS b
           JOIN listings AS l ON l.id = b.listing_id
           JOIN payments AS p ON p.booking_id = b.id AND p.status = 'paid'
          WHERE b.host_id = ? AND b.status IN ('confirmed', 'cancelled') AND substr(b.check_in, 1, 7) = ?`,
      )
      .all(actor.id, month) as {
      city: string;
      status: 'confirmed' | 'cancelled';
      lines_json: string;
      refunded: number;
    }[];

    const byCity = new Map<string, number>();
    for (const row of rows) {
      const tax = amountFor(JSON.parse(row.lines_json) as QuoteLine[], 'external');
      const kept = row.status === 'cancelled' ? Math.max(0, tax - row.refunded) : tax;
      byCity.set(row.city, (byCity.get(row.city) ?? 0) + kept);
    }
    return [...byCity]
      .filter(([, collected]) => collected > 0)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([city, collected]) => ({ city, collected }));
  }
}
