import { recordDecision } from '../audit/audit';
import { clockIso } from '../clock';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';
import type { Currency } from '../listings/currencies';

/** The most running costs a month may have, in cents: what the amount column holds. */
export const MAX_RUNNING_COSTS = 2_147_483_647;

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/**
 * The transparency indicators of one month (request 82). `bookings` is a count; the amounts are in cents. `providerFees` and
 * `costPerBooking` are in euros, and `costPerBooking` is `null` when the month has no booking. `otherProviderFees` are the provider's
 * fees in the other currencies (request 87), one for each currency with a fee in the month, in alphabetical order of its code.
 */
export interface Indicators {
  month: string;
  bookings: number;
  providerFees: number;
  otherProviderFees: { currency: Currency; amount: number }[];
  donations: number;
  runningCosts: number;
  costPerBooking: number | null;
}

/** Checks a month as a request gives it: `YYYY-MM`, a month of the calendar. Refused (400) otherwise. Returns it. */
export function checkMonth(month: unknown): string {
  if (typeof month !== 'string' || !MONTH.test(month)) {
    throw new Refusal(400, 'the month is YYYY-MM');
  }
  return month;
}

/**
 * The running costs of a booking in cents: the running costs and the provider's fees of the month, divided by its bookings, rounded
 * half up to the cent. `null` when there was no booking. For 50,000 of running costs and 1,234 of fees over 40 bookings, 1,281.
 */
export function costPerBooking(runningCosts: number, providerFees: number, bookings: number): number | null {
  if (bookings === 0) {
    return null;
  }
  // floor(x + 1/2) for x = total / bookings, in whole numbers: no floating-point rounding can move a half.
  const total = runningCosts + providerFees;
  return Math.floor((2 * total + bookings) / (2 * bookings));
}

/**
 * OpenStay's transparency (request 82): what each month cost to run, and what it took in, as numbers only. Anyone reads a month's
 * indicators; only an administrator enters running costs, and each entry is written to the audit log with the decision.
 *
 * A month is UTC, by OpenStay's clock. A booking counts in the month it was confirmed (its history's `confirmed`); a payment or a
 * donation counts in the month OpenStay learned that it succeeded. A later refund, cancellation or lapse takes nothing out of a month.
 * Reads derive everything from what is stored; nothing is written by a read.
 */
export class Transparency {
  constructor(private readonly database: Database) {}

  /**
   * Sets the running costs of a month, in cents, replacing any amount entered before, and writes the entry of the audit log in the same
   * transaction. Refused (400) for a month that is not `YYYY-MM` or an amount that is not a whole number of cents from 0 up.
   * Answers the amount as it is kept.
   */
  async setRunningCosts(month: string, adminId: string, amount: number): Promise<number> {
    checkMonth(month);
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_RUNNING_COSTS) {
      throw new Refusal(400, 'the running costs are a whole number of cents, 0 or more');
    }
    return inTransaction(this.database, async () => {
      await this.database
        .prepare(
          'INSERT INTO running_costs (month, amount) VALUES (?, ?) ON CONFLICT (month) DO UPDATE SET amount = EXCLUDED.amount',
        )
        .run(month, amount);
      await recordDecision(this.database, {
        at: clockIso(),
        adminId,
        action: 'running-costs-set',
        subjectId: month,
        note: null,
      });
      return amount;
    });
  }

  /** The indicators of a month (`YYYY-MM`). Refused (400) for a month that is not one. */
  async indicatorsOf(month: string): Promise<Indicators> {
    checkMonth(month);
    const bookings = await this.count(
      "SELECT COUNT(*) AS total FROM booking_history WHERE status = 'confirmed' AND substr(at, 1, 7) = ?",
      month,
    );
    // A payment through the provider counts by the month OpenStay learned it succeeded (`learned_at`, or `settled_at` for one
    // succeeded before that was kept). A donation is paid through the provider too, and is dated by `settled_at` (its learning time).
    // Donations are in euros; the fees are added up per currency, never across two (request 87).
    const fees = (await this.database
      .prepare(
        `SELECT f.currency AS currency, COALESCE(SUM(f.fee), 0) AS total FROM (
           SELECT fee, currency, COALESCE(learned_at, settled_at) AS at FROM payments WHERE status = 'succeeded'
           UNION ALL
           SELECT fee, 'EUR' AS currency, settled_at AS at FROM donations WHERE status = 'paid'
         ) f
          WHERE substr(f.at, 1, 7) = ?
          GROUP BY f.currency
          ORDER BY f.currency`,
      )
      .all<{ currency: Currency; total: number }>(month)) as { currency: Currency; total: number }[];
    const providerFees = Number(fees.find(fee => fee.currency === 'EUR')?.total ?? 0);
    const otherProviderFees = fees
      .filter(fee => fee.currency !== 'EUR' && Number(fee.total) > 0)
      .map(fee => ({ currency: fee.currency, amount: Number(fee.total) }));
    const donations = await this.count(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM donations WHERE status = 'paid' AND substr(settled_at, 1, 7) = ?",
      month,
    );
    const runningCosts = await this.count('SELECT amount AS total FROM running_costs WHERE month = ?', month);
    return {
      month,
      bookings,
      providerFees,
      otherProviderFees,
      donations,
      runningCosts,
      costPerBooking: costPerBooking(runningCosts, providerFees, bookings),
    };
  }

  /** A single number a query answers for a month; 0 when the query finds no row. */
  private async count(sql: string, month: string): Promise<number> {
    const row = await this.database.prepare(sql).get<{ total: number | null }>(month);
    return row?.total ?? 0;
  }
}
