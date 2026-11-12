import type { Database } from '../database';
import { checkMonth } from '../transparency/transparency';
import { Currency, DEFAULT_CURRENCY } from '../listings/currencies';

/**
 * What the provider took for the payments of a month, and who bore it. `payments` and `amount` count the bookings' and the donations'
 * payments through the provider that succeeded in the month; `fees` is the provider's fees for them, as the provider gave them, which
 * `boreByHost` (a booking's fee, off what its host is paid) and `boreByOpenStay` (a donation's fee, OpenStay receiving the donation less
 * it) add up to, with `boreByTraveller` (a booking's fee where the booking has the card fee line, which the traveller pays, request 90):
 * `boreByHost + boreByOpenStay + boreByTraveller = fees`. All amounts are in cents.
 */
export interface ProviderCosts {
  payments: number;
  amount: number;
  fees: number;
  boreByHost: number;
  boreByOpenStay: number;
  boreByTraveller: number;
}

/**
 * The bookings a host declared paid directly in the month (its payment, or a transfer it confirmed): `payments` is how many, `amount`
 * their totals. OpenStay sees no fee for money it never handled, so `fees` is always 0.
 */
export interface DirectCosts {
  payments: number;
  amount: number;
  fees: number;
}

/**
 * The payment costs of one month (`YYYY-MM`, UTC, by OpenStay's clock) in one currency (request 87). A month with nothing reads zeros
 * everywhere.
 */
export interface PaymentCostsOfMonth {
  month: string;
  currency: Currency;
  provider: ProviderCosts;
  direct: DirectCosts;
}

/** One branch of the query: what it counted, and the fees it counted. */
interface Branch {
  source: 'booking' | 'traveller' | 'donation' | 'direct';
  payments: number;
  amount: number;
  fees: number;
}

const NOTHING: Omit<Branch, 'source'> = { payments: 0, amount: 0, fees: 0 };

/**
 * The payment costs of a month (request 83). Read-only: it derives everything from what is stored, and a refund changes nothing it
 * reads. Each branch of the one query is dated by its own moment, so the three are read in one snapshot:
 *
 * - a booking's payment through the provider counts in the month OpenStay learned it succeeded (`learned_at`, or `settled_at` for one
 *   succeeded before that was kept), and its fee is borne by its host, or by its traveller when the booking has the card fee line;
 * - a donation paid through the provider counts in the month it was paid (`settled_at`, OpenStay's own time), and its fee is borne by
 *   OpenStay;
 * - a booking its host declared paid directly counts in the month the declaration was kept (`created_at`), with no fee.
 *
 * A payment that failed, one still under way, and a refund are not read at all. Only the payments in the currency asked are counted, and
 * donations, which are in euros, only when euros are asked.
 */
export class PaymentCosts {
  constructor(private readonly database: Database) {}

  /**
   * The costs of `month` (`YYYY-MM`) in `currency`, euros when none is given. Refused (400) for a month that is not one.
   */
  async of(month: string, currency: Currency = DEFAULT_CURRENCY): Promise<PaymentCostsOfMonth> {
    checkMonth(month);
    // Donations are in euros: they are counted only for euros.
    const donationsCount = currency === 'EUR';
    const rows = await this.database
      .prepare(
        `SELECT CASE WHEN b.lines::jsonb @> '[{"label":"cardFee"}]' THEN 'traveller' ELSE 'booking' END AS source,
                COUNT(*) AS payments, COALESCE(SUM(p.amount), 0) AS amount, COALESCE(SUM(p.fee), 0) AS fees
           FROM payments p JOIN bookings b ON b.id = p.booking_id
          WHERE p.status = 'succeeded' AND p.currency = ? AND substr(COALESCE(p.learned_at, p.settled_at), 1, 7) = ?
          GROUP BY 1
         UNION ALL
         SELECT 'donation', COUNT(*), COALESCE(SUM(amount), 0), COALESCE(SUM(fee), 0)
           FROM donations
          WHERE status = 'paid' AND ? AND substr(settled_at, 1, 7) = ?
         UNION ALL
         SELECT 'direct', COUNT(*), COALESCE(SUM(amount), 0), 0
           FROM payments
          WHERE status = 'declared' AND currency = ? AND substr(created_at, 1, 7) = ?`,
      )
      .all<Branch>(currency, month, donationsCount, month, currency, month);
    const booking = rowOf(rows, 'booking');
    const traveller = rowOf(rows, 'traveller');
    const donation = rowOf(rows, 'donation');
    const direct = rowOf(rows, 'direct');
    return {
      month,
      currency,
      provider: {
        payments: booking.payments + traveller.payments + donation.payments,
        amount: booking.amount + traveller.amount + donation.amount,
        fees: booking.fees + traveller.fees + donation.fees,
        boreByHost: booking.fees,
        boreByOpenStay: donation.fees,
        boreByTraveller: traveller.fees,
      },
      direct: { payments: direct.payments, amount: direct.amount, fees: 0 },
    };
  }
}

/** The totals of one branch; zeros when the query returned no row for it. */
function rowOf(rows: Branch[], source: Branch['source']): Omit<Branch, 'source'> {
  const row = rows.find(candidate => candidate.source === source);
  return row === undefined
    ? NOTHING
    : { payments: Number(row.payments), amount: Number(row.amount), fees: Number(row.fees) };
}
