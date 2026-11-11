import type { Database } from '../database';
import type { Currency } from '../listings/currencies';
import { currencyOf } from '../listings/currencies';
import type { HouseRules } from '../listings/house-rules';
import type { CancellationPolicy } from '../listings/listings';
import type { QuoteLine } from '../quotes/quotes';

/**
 * The conditions a booking was under from `since`, until the next version began. Version 1 is the booking's own, made
 * by its traveller when the booking was made; each change of its dates adds one, made by the traveller who changed them.
 * A version is written once and never changes.
 */
export interface Conditions {
  version: number;
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  /** The currency of the version's amounts, the booking's (request 87). */
  currency: Currency;
  cancellationPolicy: CancellationPolicy;
  houseRules: HouseRules;
}

/** The conditions a new version is written with: a version as it is, all but its number, which the database gives. */
export type NewConditions = Omit<Conditions, 'version'>;

interface Row {
  version: number;
  since: string;
  by_account: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines: string;
  total: number;
  currency: string;
  cancellation_policy: CancellationPolicy;
  house_rules: string;
}

/**
 * Writes the next version of a booking's conditions. Call it in the transaction that makes the change, so a refused
 * change writes no version.
 */
export async function recordConditions(
  database: Database,
  bookingId: string,
  conditions: NewConditions,
): Promise<void> {
  const { next } = (await database
    .prepare('SELECT COALESCE(MAX(version), 0) + 1 AS next FROM booking_conditions WHERE booking_id = ?')
    .get<{ next: number }>(bookingId))!;
  await database
    .prepare(
      `INSERT INTO booking_conditions (booking_id, version, since, by_account, check_in, check_out, guests, lines, total,
                                       cancellation_policy, house_rules, currency)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      bookingId,
      next,
      conditions.since,
      conditions.by,
      conditions.checkIn,
      conditions.checkOut,
      conditions.guests,
      JSON.stringify(conditions.lines),
      conditions.total,
      conditions.cancellationPolicy,
      JSON.stringify(conditions.houseRules),
      conditions.currency,
    );
}

/** Every version of a booking's conditions, the oldest first. */
export async function conditionsOf(database: Database, bookingId: string): Promise<Conditions[]> {
  const rows = await database
    .prepare('SELECT * FROM booking_conditions WHERE booking_id = ? ORDER BY version')
    .all<Row>(bookingId);
  return rows.map(row => ({
    version: row.version,
    since: row.since,
    by: row.by_account,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines: JSON.parse(row.lines) as QuoteLine[],
    total: row.total,
    currency: currencyOf(row.currency),
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules) as HouseRules,
  }));
}
