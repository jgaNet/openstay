import type { Database } from '../database';
import { TAX_RECIPIENT } from '../bookings/cancellation';
import { isCardFee } from '../quotes/card-fees';
import { Refusal } from '../errors';
import type { QuoteLine } from '../quotes/quotes';
import type { Currency } from '../listings/currencies';

/** The tourist tax one city collected in one currency: the city's name, the currency, and the amount in its minor unit. */
export interface CollectedTax {
  city: string;
  currency: Currency;
  collected: number;
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/**
 * The tourist tax a host collected in a month, per city and currency, for remitting it (request 87: one line for each, never two
 * currencies added up). A booking counts when its check-in falls in the
 * month, its payment succeeded through the provider (a payment the host declared counts nothing), and it is confirmed or
 * cancelled: a lapsed one counts nothing. Its tax is the external line of its lines. What counts is the tax not refunded:
 * refunds of the booking, the ones the provider said succeeded, come off the tax first, since the tax is the part a
 * cancellation gives back in full. A booking whose refunds reach its tax counts nothing.
 */
export class HostTouristTax {
  constructor(private readonly database: Database) {}

  /**
   * The cities with something collected in the month (`YYYY-MM`), in alphabetical order, each with its currencies in alphabetical
   * order. A month that is not `YYYY-MM` is refused (400).
   */
  async collectedOf(hostId: string, month: string): Promise<CollectedTax[]> {
    if (!MONTH.test(month)) {
      throw new Refusal(400, 'the month is YYYY-MM');
    }
    const rows = (await this.database
      .prepare(
        `SELECT l.city AS city, p.currency AS currency, b.lines AS lines, p.amount AS paid,
                (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r
                  WHERE r.booking_id = b.id AND r.status = 'succeeded') AS refunded
           FROM payments p
           JOIN bookings b ON b.id = p.booking_id
           JOIN listings l ON l.id = b.listing_id
          WHERE p.status = 'succeeded' AND b.host_id = ? AND b.status IN ('confirmed', 'cancelled')
            AND substr(b.check_in, 1, 7) = ?`,
      )
      .all(hostId, month)) as unknown as {
      city: string;
      currency: Currency;
      lines: string;
      paid: number;
      refunded: number;
    }[];

    const collections = new Map<string, CollectedTax>();
    for (const row of rows) {
      const tax = (JSON.parse(row.lines) as QuoteLine[])
        .filter(line => line.for === TAX_RECIPIENT && !isCardFee(line))
        .reduce((sum, line) => sum + line.amount, 0);
      const collected = Math.max(0, Math.min(tax, row.paid) - row.refunded);
      if (collected > 0) {
        const key = JSON.stringify([row.city, row.currency]);
        const sum = collections.get(key);
        collections.set(key, {
          city: row.city,
          currency: row.currency,
          collected: (sum?.collected ?? 0) + collected,
        });
      }
    }
    return [...collections.values()].sort(
      (a, b) =>
        (a.city < b.city ? -1 : a.city > b.city ? 1 : 0) ||
        (a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : 0),
    );
  }
}
