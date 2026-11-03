import type { Database } from '../database';
import { Refusal } from '../errors';

/** The days of the week a weekly payout can fall on, from Monday, as the API names them. */
export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** The schedules a host can choose: each booking paid on its own (`daily`), or the due bookings paid together once a week (`weekly`). */
export const SCHEDULES = ['daily', 'weekly'] as const;
export type Schedule = (typeof SCHEDULES)[number];

/** A host's payout schedule as the host sees it: `weekday` is `null` for a daily schedule. */
export interface PayoutSchedule {
  schedule: Schedule;
  weekday: Weekday | null;
}

/** What a host is paid by while it has chosen no schedule. */
export const DEFAULT_PAYOUT_SCHEDULE: PayoutSchedule = { schedule: 'daily', weekday: null };

/** The weekday of the UTC day that contains `time` (a unix time in milliseconds). */
export function weekdayOf(time: number): Weekday {
  // getUTCDay counts from Sunday = 0; WEEKDAYS counts from Monday.
  return WEEKDAYS[(new Date(time).getUTCDay() + 6) % 7];
}

/**
 * Reads the schedule a host asks for. `schedule` is `daily` or `weekly`; a weekly schedule names its `weekday`, and a daily one has
 * none (its weekday, if sent, is dropped, so the answer reads `null`). Anything else is refused (400) and changes nothing.
 */
export function scheduleOf(input: { schedule: string; weekday?: string | null }): PayoutSchedule {
  if (!(SCHEDULES as readonly string[]).includes(input.schedule)) {
    throw new Refusal(400, 'the schedule is daily or weekly');
  }
  const weekday = input.weekday ?? null;
  if (weekday !== null && !(WEEKDAYS as readonly string[]).includes(weekday)) {
    throw new Refusal(400, 'the weekday is monday, tuesday, wednesday, thursday, friday, saturday or sunday');
  }
  if (input.schedule === 'daily') {
    return DEFAULT_PAYOUT_SCHEDULE;
  }
  if (weekday === null) {
    throw new Refusal(400, 'a weekly schedule names its weekday: monday to sunday');
  }
  return { schedule: 'weekly', weekday: weekday as Weekday };
}

interface Row {
  schedule: Schedule;
  weekday: Weekday | null;
}

/** The payout schedules of the hosts: one per host, daily while a host has none. */
export class PayoutSchedules {
  constructor(private readonly database: Database) {}

  /** The host's schedule as it stands: daily, unless the host has chosen another. */
  async forHost(hostId: string): Promise<PayoutSchedule> {
    const row = (await this.database
      .prepare('SELECT schedule, weekday FROM payout_schedules WHERE host_id = ?')
      .get(hostId)) as Row | undefined;
    return row === undefined ? DEFAULT_PAYOUT_SCHEDULE : { schedule: row.schedule, weekday: row.weekday };
  }

  /**
   * Keeps the host's schedule as chosen. It changes what is paid from the next run on: bookings already paid, or with a payout
   * made for them that has not failed, are not paid again, and a booking not yet due or not yet paid is paid under the new one.
   */
  async setFor(hostId: string, chosen: PayoutSchedule): Promise<void> {
    await this.database
      .prepare(
        `INSERT INTO payout_schedules (host_id, schedule, weekday) VALUES (?, ?, ?)
           ON CONFLICT (host_id) DO UPDATE SET schedule = excluded.schedule, weekday = excluded.weekday`,
      )
      .run(hostId, chosen.schedule, chosen.weekday);
  }
}
