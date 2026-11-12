import { recordDecision } from '../audit/audit';
import { clockIso } from '../clock';
import type { Database } from '../database';
import { Refusal, RuleRefusal } from '../errors';
import { nightsOf, NightRange } from '../listings/calendar';
import { cityKey } from '../listings/listings';
import { inTransaction } from '../transactions';

/** The name of the rule a stay is refused under when it would pass its city's cap (request 93). */
export const NIGHT_CAP_RULE = 'NIGHT_CAP';

/** The fewest and the most nights a city's cap may be (request 93), the bounds included. */
export const MIN_NIGHT_CAP = 1;
export const MAX_NIGHT_CAP = 365;

/**
 * Checks a city's cap as an administrator sends it (request 93): a whole number of nights from 1 to 365, or `null` to lift the cap.
 * Refused (422) otherwise. Answers the cap as it is kept.
 */
export function checkNightCap(nights: unknown): number | null {
  if (nights === null) {
    return null;
  }
  if (typeof nights !== 'number' || !Number.isSafeInteger(nights) || nights < MIN_NIGHT_CAP || nights > MAX_NIGHT_CAP) {
    throw new Refusal(422, `nights is a whole number from ${MIN_NIGHT_CAP} to ${MAX_NIGHT_CAP}, or null`);
  }
  return nights;
}

/** The first day of a calendar year, as `YYYY-MM-DD`. Years are four digits, so the text compares in date order. */
function yearStart(year: number): string {
  return `${String(year).padStart(4, '0')}-01-01`;
}

/** The nights of a stay that fall in `year`, by the stay's dates: each night is counted in the year of its date. */
export function nightsIn(stay: NightRange, year: number): number {
  return nightsOf(stay).filter(night => Number(night.slice(0, 4)) === year).length;
}

/** The years a stay takes a night in, the oldest first. */
export function yearsOf(stay: NightRange): number[] {
  const years = new Set(nightsOf(stay).map(night => Number(night.slice(0, 4))));
  return [...years].sort((a, b) => a - b);
}

/**
 * The nights the confirmed bookings of a listing take in `year`, by their current dates (after a change of dates, request 19).
 * `except` leaves one booking out, by its id; only a confirmed booking counts, so a request, a declined, expired, cancelled or
 * lapsed booking counts nothing.
 */
export async function confirmedNightsIn(
  database: Database,
  listingId: string,
  year: number,
  except?: string,
): Promise<number> {
  const rows = await database
    .prepare(
      `SELECT check_in, check_out FROM bookings
        WHERE listing_id = ? AND status = 'confirmed' AND id <> ? AND check_in < ? AND check_out > ?`,
    )
    .all<{ check_in: string; check_out: string }>(listingId, except ?? '', yearStart(year + 1), yearStart(year));
  return rows.reduce((sum, row) => sum + nightsIn({ from: row.check_in, to: row.check_out }, year), 0);
}

/**
 * The night caps of the cities (request 93), kept in the database it was given. A city with no cap, or one that was lifted, has none.
 */
export class NightCaps {
  constructor(private readonly database: Database) {}

  /** The cap of a city, whatever the case of its name: `null` when it has none. */
  async capOf(city: string): Promise<number | null> {
    return capOfKey(this.database, cityKey(city));
  }

  /**
   * Sets a city's cap, whatever the case of its name, or lifts it with `null`: the cap given replaces the one the city had. Writes its
   * entry of the audit log (request 67) in the same transaction. Refused (422) when the cap is not checkable (see `checkNightCap`) or the
   * city is empty; then nothing is kept. Answers the cap as it is kept.
   */
  async set(adminId: string, city: string, input: unknown): Promise<number | null> {
    const key = cityKey(city);
    if (key === '') {
      throw new Refusal(422, 'the city is needed');
    }
    const nights = checkNightCap(input);
    return inTransaction(this.database, async () => {
      await this.database
        .prepare(
          `INSERT INTO city_night_caps (city_key, nights) VALUES (?, ?)
           ON CONFLICT (city_key) DO UPDATE SET nights = EXCLUDED.nights`,
        )
        .run(key, nights);
      await recordDecision(this.database, {
        at: clockIso(),
        adminId,
        action: 'city-night-cap-set',
        subjectId: key,
        note: null,
      });
      return nights;
    });
  }

  /**
   * Refuses (422, naming `NIGHT_CAP`) a stay of a listing that would make its nights in some year more than its city's cap (request 93).
   * Each year the stay takes a night in is counted: the confirmed nights of the listing in that year, `except` left out, plus the stay's
   * nights in it. A listing whose city has no cap is never refused. Only the stay's own years are checked, so a booking confirmed before
   * a cap was set is not refused for the nights it already had, and a change of dates is not refused for a year it does not touch.
   */
  async checkStay(listingId: string, stay: NightRange, except?: string): Promise<void> {
    const row = (await this.database.prepare('SELECT city_key FROM listings WHERE id = ?').get(listingId)) as
      { city_key: string } | undefined;
    if (row === undefined) {
      return;
    }
    const cap = await capOfKey(this.database, row.city_key);
    if (cap === null) {
      return;
    }
    for (const year of yearsOf(stay)) {
      const booked = (await confirmedNightsIn(this.database, listingId, year, except)) + nightsIn(stay, year);
      if (booked > cap) {
        throw new RuleRefusal(NIGHT_CAP_RULE);
      }
    }
  }

  /** The nights a listing's confirmed bookings take in `year`, and the cap of its city (request 93). */
  async nightsBooked(listingId: string, city: string, year: number): Promise<{ nights: number; cap: number | null }> {
    return {
      nights: await confirmedNightsIn(this.database, listingId, year),
      cap: await this.capOf(city),
    };
  }
}

async function capOfKey(database: Database, key: string): Promise<number | null> {
  const row = (await database.prepare('SELECT nights FROM city_night_caps WHERE city_key = ?').get(key)) as
    { nights: number | null } | undefined;
  return row?.nights ?? null;
}
