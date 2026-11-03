import type { Database } from '../database';
import { DAYS_OF_WEEK, type DayOfWeek } from '../listings/arrival-days';

/**
 * A host's payout schedule. `daily` pays each booking once it is due. `weekly` pays everything due to the host in one payout,
 * on `weekday` (in UTC), and nothing on the other days. `weekday` is `null` for `daily`.
 */
export interface PayoutSchedule {
  readonly schedule: 'daily' | 'weekly';
  readonly weekday: DayOfWeek | null;
}

/** The schedule of a host who has set none: each booking is paid once it is due. */
export const DEFAULT_PAYOUT_SCHEDULE: PayoutSchedule = { schedule: 'daily', weekday: null };

/** The day of the week `now` is on, in UTC. The week starts on Monday, as in `DAYS_OF_WEEK`. */
export function utcWeekday(now: Date): DayOfWeek {
  return DAYS_OF_WEEK[(now.getUTCDay() + 6) % 7];
}

interface ScheduleRow {
  schedule: PayoutSchedule['schedule'];
  weekday: DayOfWeek | null;
}

/** Reads and writes the payout schedules of hosts in the database. */
export class PayoutScheduleStore {
  constructor(private readonly db: Database) {}

  /** The schedule of the host `hostId`: the one they set, or `daily` when they set none. */
  async find(hostId: string): Promise<PayoutSchedule> {
    const row = await this.db.get<ScheduleRow>('SELECT schedule, weekday FROM payout_schedules WHERE host_id = $1', [
      hostId,
    ]);
    return row ? { schedule: row.schedule, weekday: row.weekday } : DEFAULT_PAYOUT_SCHEDULE;
  }

  /** Sets the schedule of the host `hostId`, replacing the one they had. */
  async set(hostId: string, schedule: PayoutSchedule, at: string): Promise<void> {
    await this.db.run(
      `INSERT INTO payout_schedules (host_id, schedule, weekday, set_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (host_id) DO UPDATE SET schedule = EXCLUDED.schedule, weekday = EXCLUDED.weekday, set_at = EXCLUDED.set_at`,
      [hostId, schedule.schedule, schedule.weekday, at],
    );
  }
}
