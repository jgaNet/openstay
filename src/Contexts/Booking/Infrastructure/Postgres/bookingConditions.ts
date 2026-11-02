import type { Statements } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { BookingLine } from '@Contexts/Booking/Domain/Booking/Booking';
import { ConditionsVersionSnapshot, storedConditionsVersion } from '@Contexts/Booking/Domain/Booking/ConditionsVersion';
import { HouseRules } from '@Contexts/Booking/Domain/HouseRules';

/** The columns of a booking's row that its first conditions are read from, when it predates the versions. */
export interface ConditionsRow {
  id: string;
  created_at: string;
  traveller_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines: string;
  cancellation_policy: string;
  house_pets: number;
  house_smoking: number;
  house_events: number;
  house_check_in_from: string;
  house_check_out_before: string;
}

/** A row of `booking_conditions`, as stored. */
interface VersionRow {
  since: string;
  made_by: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines: string;
  cancellation_policy: string;
  house_pets: number;
  house_smoking: number;
  house_events: number;
  house_check_in_from: string;
  house_check_out_before: string;
}

/**
 * The versions of a booking's conditions, oldest first, from the connection given: the rows of `booking_conditions` when
 * the booking has any, and otherwise the one version its row records, brought in by its traveller at its creation (a
 * booking made before the versions were kept; docs/adr/0026-the-conditions-as-they-were-accepted.md).
 */
export async function conditionsOf(connection: Statements, row: ConditionsRow): Promise<ConditionsVersionSnapshot[]> {
  const rows = await connection.all<VersionRow>(
    `SELECT since, made_by, check_in, check_out, guests, lines, cancellation_policy, house_pets, house_smoking,
         house_events, house_check_in_from, house_check_out_before
       FROM booking_conditions WHERE booking_id = ? ORDER BY version`,
    row.id,
  );
  if (rows.length === 0) {
    return storedConditionsVersion({
      since: row.created_at,
      by: row.traveller_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: Number(row.guests),
      lines: JSON.parse(row.lines) as BookingLine[],
      cancellationPolicy: row.cancellation_policy,
      houseRules: houseRulesOf(row),
    });
  }

  return rows.map(version => ({
    since: version.since,
    by: version.made_by,
    checkIn: version.check_in,
    checkOut: version.check_out,
    guests: Number(version.guests),
    lines: JSON.parse(version.lines) as BookingLine[],
    cancellationPolicy: version.cancellation_policy,
    houseRules: houseRulesOf(version),
  }));
}

/**
 * Appends the versions of a booking's conditions at their positions, oldest first; a version already stored is left as it
 * is, so a stored version never changes.
 */
export async function insertConditions(
  connection: Statements,
  bookingId: string,
  versions: ConditionsVersionSnapshot[],
): Promise<void> {
  for (const [index, version] of versions.entries()) {
    await connection.run(
      `INSERT INTO booking_conditions (booking_id, version, since, made_by, check_in, check_out, guests, lines,
         cancellation_policy, house_pets, house_smoking, house_events, house_check_in_from, house_check_out_before)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      bookingId,
      index + 1,
      version.since,
      version.by,
      version.checkIn,
      version.checkOut,
      version.guests,
      JSON.stringify(version.lines),
      version.cancellationPolicy,
      version.houseRules.pets ? 1 : 0,
      version.houseRules.smoking ? 1 : 0,
      version.houseRules.events ? 1 : 0,
      version.houseRules.checkInFrom,
      version.houseRules.checkOutBefore,
    );
  }
}

function houseRulesOf(row: {
  house_pets: number;
  house_smoking: number;
  house_events: number;
  house_check_in_from: string;
  house_check_out_before: string;
}): HouseRules {
  return {
    pets: Number(row.house_pets) === 1,
    smoking: Number(row.house_smoking) === 1,
    events: Number(row.house_events) === 1,
    checkInFrom: row.house_check_in_from,
    checkOutBefore: row.house_check_out_before,
  };
}
