import type { Account } from '../accounts/accounts';
import type { Database } from '../database';
import { HttpError } from '../http';
import { requireObject, requireString } from '../fields';
import { WEEKDAYS, type Weekday } from '../listings/arrival-days';

/** How a host is paid: `daily` pays each booking as it is due, `weekly` pays what is due on a weekday in one payout. */
export const PAYOUT_SCHEDULES = ['daily', 'weekly'] as const;
export type PayoutSchedule = (typeof PAYOUT_SCHEDULES)[number];

/** A host's payout schedule as the host reads and sets it. `weekday` is `null` for a daily schedule. */
export interface PayoutScheduleSettings {
  schedule: PayoutSchedule;
  weekday: Weekday | null;
}

/** A host that has never set a schedule is paid daily. */
const DAILY: PayoutScheduleSettings = { schedule: 'daily', weekday: null };

/**
 * The payout schedule of each host: how it is paid, as `Payouts` applies it. A host with none set is paid `daily`. Only a host
 * has one: anyone else is `403`. Setting it changes nothing already paid or requested: a booking due under the old schedule is
 * paid under the new one when it comes due, and is never paid twice, nor skipped.
 */
export class PayoutSchedules {
  constructor(private readonly database: Database) {}

  /** The host's schedule. Only a host may read it; anyone else is `403`. */
  async read(actor: Account): Promise<PayoutScheduleSettings> {
    requireHost(actor, 'only a host has a payout schedule');
    const row = await this.database.get<{ schedule: PayoutSchedule; weekday: Weekday | null }>(
      'SELECT schedule, weekday FROM payout_schedules WHERE host_id = ?',
      [actor.id],
    );
    return row === undefined ? DAILY : { schedule: row.schedule, weekday: row.weekday };
  }

  /**
   * Sets the host's schedule from `body`: `schedule` is `daily` or `weekly`, and `weekday` a day of the week, which a weekly
   * schedule needs and a daily one has none of. A body that is not an object or lacks a string is `400`; a schedule or weekday
   * that is not one of the allowed values, or a weekday given with a daily schedule, is `422`. Only a host may set it: anyone else
   * is `403`.
   */
  async set(actor: Account, body: unknown): Promise<PayoutScheduleSettings> {
    requireHost(actor, 'only a host has a payout schedule');
    const fields = requireObject(body);
    const schedule = requireString(fields, 'schedule');
    if (!(PAYOUT_SCHEDULES as readonly string[]).includes(schedule)) {
      throw new HttpError(422, `schedule must be daily or weekly; ${schedule} is not`);
    }
    let weekday: Weekday | null = null;
    if (schedule === 'weekly') {
      const given = requireString(fields, 'weekday');
      if (!(WEEKDAYS as readonly string[]).includes(given)) {
        throw new HttpError(422, `weekday must be among ${WEEKDAYS.join(', ')}; ${given} is not`);
      }
      weekday = given as Weekday;
    } else if (fields.weekday !== undefined && fields.weekday !== null) {
      throw new HttpError(422, 'a daily schedule has no weekday');
    }
    await this.database.run(
      `INSERT INTO payout_schedules (host_id, schedule, weekday) VALUES (?, ?, ?)
       ON CONFLICT (host_id) DO UPDATE SET schedule = EXCLUDED.schedule, weekday = EXCLUDED.weekday`,
      [actor.id, schedule, weekday],
    );
    return { schedule: schedule as PayoutSchedule, weekday };
  }
}

function requireHost(actor: Account, message: string): void {
  if (!actor.roles.includes('host')) {
    throw new HttpError(403, message);
  }
}
