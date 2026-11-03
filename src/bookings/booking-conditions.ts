import type { Database } from '../database';
import type { HouseRules } from '../listings/house-rules';
import type { CancellationPolicy } from '../listings/listing';
import type { QuoteLine } from '../quotes/quote';

/** One version of the conditions a booking was under: when it began, who brought it, and what it said. Never rewritten. */
export interface Conditions {
  readonly version: number;
  readonly since: string;
  readonly by: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guests: number;
  readonly lines: readonly QuoteLine[];
  readonly total: number;
  readonly cancellationPolicy: CancellationPolicy;
  readonly houseRules: HouseRules;
}

interface ConditionsRow {
  version: number;
  since: string;
  by_account_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines: string;
  total: number;
  cancellation_policy: CancellationPolicy;
  house_rules: string;
}

/**
 * Appends the next version of a booking's conditions, from the booking as it now is. Call it inside the write
 * transaction that makes the booking or changes its stay.
 */
export async function recordConditions(db: Database, bookingId: string, by: string, since: string): Promise<void> {
  await db.run(
    `INSERT INTO booking_conditions (booking_id, version, since, by_account_id, check_in, check_out, guests, lines, total,
                                     cancellation_policy, house_rules)
     SELECT id, (SELECT COUNT(*) FROM booking_conditions WHERE booking_id = bookings.id) + 1, $1, $2, check_in, check_out,
            guests, lines, total, cancellation_policy, house_rules
     FROM bookings WHERE id = $3`,
    [since, by, bookingId],
  );
}

/** The versions of a booking's conditions, the oldest first. */
export async function conditionsOf(db: Database, bookingId: string): Promise<Conditions[]> {
  const rows = await db.all<ConditionsRow>('SELECT * FROM booking_conditions WHERE booking_id = $1 ORDER BY version', [
    bookingId,
  ]);
  return rows.map(row => ({
    version: row.version,
    since: row.since,
    by: row.by_account_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines: JSON.parse(row.lines) as QuoteLine[],
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules) as HouseRules,
  }));
}
