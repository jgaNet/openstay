import type { Database } from '../database';
import { TAX_RECIPIENT } from '../bookings/cancellation';
import { Refusal } from '../errors';
import type { QuoteLine } from '../quotes/quotes';

/** The tourist tax one city collected: the city's name and the amount in cents. */
export interface CollectedTax {
  city: string;
  collected: number;
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/**
 * The tourist tax a host collected in a month, per city, for remitting it. A booking counts when its check-in falls in the
 * month, its payment succeeded through the provider (a payment the host declared counts nothing), and it is confirmed or
 * cancelled: a lapsed one counts nothing. Its tax is the external line of its lines. What counts is the tax not refunded:
 * refunds of the booking, the ones the provider said succeeded, come off the tax first, since the tax is the part a
 * cancellation gives back in full. A booking whose refunds reach its tax counts nothing.
 */
export class HostTouristTax {
  constructor(private readonly database: Database) {}

  /**
   * The cities with something collected in the month (`YYYY-MM`), in alphabetical order. A month that is not `YYYY-MM`
   * is refused (400).
   */
  async collectedOf(hostId: string, month: string): Promise<CollectedTax[]> {
    if (!MONTH.test(month)) {
      throw new Refusal(400, 'the month is YYYY-MM');
    }
    const rows = (await this.database
      .prepare(
        `SELECT l.city AS city, b.lines AS lines, p.amount AS paid,
                (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r
                  WHERE r.booking_id = b.id AND r.status = 'succeeded') AS refunded
           FROM payments p
           JOIN bookings b ON b.id = p.booking_id
           JOIN listings l ON l.id = b.listing_id
          WHERE p.status = 'succeeded' AND b.host_id = ? AND b.status IN ('confirmed', 'cancelled')
            AND substr(b.check_in, 1, 7) = ?`,
      )
      .all(hostId, month)) as unknown as { city: string; lines: string; paid: number; refunded: number }[];

    const cities = new Map<string, number>();
    for (const row of rows) {
      const tax = (JSON.parse(row.lines) as QuoteLine[])
        .filter(line => line.for === TAX_RECIPIENT)
        .reduce((sum, line) => sum + line.amount, 0);
      const collected = Math.max(0, Math.min(tax, row.paid) - row.refunded);
      if (collected > 0) {
        cities.set(row.city, (cities.get(row.city) ?? 0) + collected);
      }
    }
    return [...cities]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([city, collected]) => ({ city, collected }));
  }
}
