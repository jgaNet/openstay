import type { DatabaseSync } from 'node:sqlite';
import type { CancellationPolicy } from '../listings/listings';
import { HouseRules, houseRulesOf } from '../listings/house-rules';
import type { QuoteLine } from '../quotes/quotes';

/**
 * A version of a booking's conditions: what the booking was under from `since` (an ISO time), and who brought it
 * (`by`, an account id). Versions are numbered from 1, oldest first. Once kept, a version never changes.
 */
export interface BookingConditions {
  version: number;
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: CancellationPolicy;
  houseRules: HouseRules;
}

/** What a new version is kept with: all of its conditions, but not its number, which is the booking's next one. */
export type ConditionsToKeep = Omit<BookingConditions, 'version'>;

interface ConditionsRow {
  version: number;
  since: string;
  by_account_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines_json: string;
  total: number;
  cancellation_policy: CancellationPolicy;
  house_rules_json: string;
}

/**
 * Keeps `conditions` as the next version of a booking. Called within the transaction that makes the change, so a version
 * is kept if and only if the change is.
 */
export function keepBookingConditions(database: DatabaseSync, bookingId: string, conditions: ConditionsToKeep): void {
  const { next } = database
    .prepare('SELECT COALESCE(MAX(version), 0) + 1 AS next FROM booking_conditions WHERE booking_id = ?')
    .get(bookingId) as { next: number };
  database
    .prepare(
      `INSERT INTO booking_conditions
         (booking_id, version, since, by_account_id, check_in, check_out, guests, lines_json, total,
          cancellation_policy, house_rules_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    );
}

/** The versions of a booking's conditions, oldest first. */
export function readBookingConditions(database: DatabaseSync, bookingId: string): BookingConditions[] {
  const rows = database
    .prepare('SELECT * FROM booking_conditions WHERE booking_id = ? ORDER BY version')
    .all(bookingId) as unknown as ConditionsRow[];
  return rows.map(row => ({
    version: row.version,
    since: row.since,
    by: row.by_account_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines: JSON.parse(row.lines_json) as QuoteLine[],
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    houseRules: houseRulesOf(row.house_rules_json),
  }));
}
