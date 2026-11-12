import type { Database } from '../database';
import { Refusal } from '../errors';
import { nightsBetween } from '../dates';
import { Currency, currencyOf, MINOR_UNITS } from '../listings/currencies';
import { BASE, RateTable, Rates } from '../rates/rates';

/** The bookings a host has in one country and currency that count for a year (request 94). Amounts are in the currency's minor unit. */
export interface HostsReportRow {
  hostId: string;
  country: string;
  currency: Currency;
  bookings: number;
  nights: number;
  paid: number;
  fees: number;
  reportable: boolean;
}

/** The bookings of a host that reach the count, or the amount in euros, that make it reportable (request 94). */
export const REPORTABLE_BOOKINGS = 30;
/** The amount in euros, in whole euros, that makes a host reportable (request 94). */
export const REPORTABLE_EUROS = 2000;

/** One millionth, the unit rates are kept in (request 88): a rate of 1 euro is 1,000,000 of them. */
const SCALE = 1_000_000n;

/** An exact amount: a fraction of two whole numbers, so euros converted at a rate are compared without rounding. */
interface Fraction {
  num: bigint;
  den: bigint;
}

/** The year a request names: four digits, otherwise a 400. */
export function checkYear(year: unknown): string {
  if (typeof year !== 'string' || !/^\d{4}$/.test(year)) {
    throw new Refusal(400, 'the year is YYYY');
  }
  return year;
}

/**
 * The yearly report on hosts (request 94), read by administrators only. For a year, a booking counts when its check-in falls in it,
 * its payment succeeded through the provider (whatever became of the booking, cancelled included), and it was not refunded in full.
 * Its `paid` is what was paid less what was refunded of it, and its `fees` the provider's fees. Bookings are grouped by host,
 * country (the listing's) and currency (the booking's). A host is `reportable` when, across its rows, it has 30 bookings or more, or
 * `paid` of 2,000 euros or more: a currency with no rate counts nothing towards the euros, and each other currency is converted at its
 * rate as kept (how much of it one euro buys), exactly.
 *
 * Read-only: it derives everything from what is stored, and writes nothing. Dates are as the bookings keep them now, so a change of
 * dates moves a booking's year and its nights.
 */
export class HostsReport {
  constructor(
    private readonly database: Database,
    private readonly rates: Rates,
  ) {}

  /** The report for `year` (a four-digit string). Refused (400) for a year that is not four digits. */
  async of(year: unknown): Promise<HostsReportRow[]> {
    const checked = checkYear(year);
    const rows = await this.database
      .prepare(
        `SELECT b.host_id AS host_id, l.country AS country, b.currency AS currency,
                b.check_in AS check_in, b.check_out AS check_out, p.amount AS amount, p.fee AS fee,
                (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r
                  WHERE r.booking_id = b.id AND r.status = 'succeeded') AS refunded
           FROM payments p
           JOIN bookings b ON b.id = p.booking_id
           JOIN listings l ON l.id = b.listing_id
          WHERE p.status = 'succeeded' AND substr(b.check_in, 1, 4) = ?`,
      )
      .all<CountedRow>(checked);
    const table = await this.rates.current();
    return rowsOf(rows, table);
  }
}

/** A booking's payment as the query reads it: its amount and fee, what was refunded of it, and its stay's dates. */
interface CountedRow {
  host_id: string;
  country: string;
  currency: string;
  check_in: string;
  check_out: string;
  amount: number | string;
  fee: number | string;
  refunded: number | string;
}

/** The report's rows from the counted payments: those refunded in full are left out, the rest grouped and made reportable. */
function rowsOf(rows: CountedRow[], table: RateTable): HostsReportRow[] {
  const groups = new Map<string, Omit<HostsReportRow, 'reportable'>>();
  for (const row of rows) {
    const amount = Number(row.amount);
    const refunded = Number(row.refunded);
    // A booking refunded in full counts nothing; one refunded in part counts what was left paid.
    if (refunded >= amount) {
      continue;
    }
    const currency = currencyOf(row.currency);
    const key = JSON.stringify([row.host_id, row.country, currency]);
    const group = groups.get(key) ?? {
      hostId: row.host_id,
      country: row.country,
      currency,
      bookings: 0,
      nights: 0,
      paid: 0,
      fees: 0,
    };
    group.bookings += 1;
    group.nights += nightsBetween(row.check_in, row.check_out);
    group.paid += amount - refunded;
    group.fees += Number(row.fee);
    groups.set(key, group);
  }
  const grouped = [...groups.values()].sort(
    (a, b) => compare(a.hostId, b.hostId) || compare(a.country, b.country) || compare(a.currency, b.currency),
  );
  // Every row of a host carries the same `reportable`, which reads all of the host's rows together.
  const byHost = new Map<string, Omit<HostsReportRow, 'reportable'>[]>();
  for (const row of grouped) {
    byHost.set(row.hostId, [...(byHost.get(row.hostId) ?? []), row]);
  }
  const reportable = new Map<string, boolean>();
  for (const [hostId, hostRows] of byHost) {
    reportable.set(hostId, isReportable(hostRows, table));
  }
  return grouped.map(row => ({ ...row, reportable: reportable.get(row.hostId) === true }));
}

/** Whether a host's rows make it reportable: 30 bookings or more, or 2,000 euros or more paid, across all of them. */
function isReportable(rows: Omit<HostsReportRow, 'reportable'>[], table: RateTable): boolean {
  const bookings = rows.reduce((sum, row) => sum + row.bookings, 0);
  if (bookings >= REPORTABLE_BOOKINGS) {
    return true;
  }
  // The paid amounts of each currency, added up in it, then each converted to euros exactly and added up.
  const perCurrency = new Map<Currency, number>();
  for (const row of rows) {
    perCurrency.set(row.currency, (perCurrency.get(row.currency) ?? 0) + row.paid);
  }
  let euros: Fraction = { num: 0n, den: 1n };
  for (const [currency, paid] of perCurrency) {
    const inEuros = eurosOf(paid, currency, table);
    if (inEuros !== undefined) {
      euros = add(euros, inEuros);
    }
  }
  // euros.num / euros.den is at least REPORTABLE_EUROS exactly when num is at least REPORTABLE_EUROS times den.
  return euros.num >= BigInt(REPORTABLE_EUROS) * euros.den;
}

/**
 * An amount in a currency's minor unit as euros, exactly: the amount in its major unit divided by how much of the currency one euro
 * buys. `undefined` when the currency has no rate (euros have one: 1).
 */
function eurosOf(paid: number, currency: Currency, table: RateTable): Fraction | undefined {
  const rate = currency === BASE ? SCALE : table[currency];
  if (rate === undefined) {
    return undefined;
  }
  // paid / 10^digits currency, at rate / 10^6 of it per euro: paid × 10^6 / (10^digits × rate) euros.
  return reduce({ num: BigInt(paid) * SCALE, den: 10n ** BigInt(MINOR_UNITS[currency]) * rate });
}

/** The sum of two fractions, reduced. */
function add(a: Fraction, b: Fraction): Fraction {
  return reduce({ num: a.num * b.den + b.num * a.den, den: a.den * b.den });
}

/** A fraction in lowest terms, with a positive denominator. */
function reduce({ num, den }: Fraction): Fraction {
  const divisor = gcd(num < 0n ? -num : num, den);
  return { num: num / divisor, den: den / divisor };
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a;
  let y = b;
  while (y !== 0n) {
    [x, y] = [y, x % y];
  }
  return x === 0n ? 1n : x;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
