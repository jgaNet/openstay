/** When a host is paid: per booking as each stay begins (`daily`, the default), or once a week on a weekday (feature 47). */
export enum PayoutSchedule {
  DAILY = 'daily',
  WEEKLY = 'weekly',
}

export function isPayoutSchedule(value: unknown): value is PayoutSchedule {
  return Object.values(PayoutSchedule).includes(value as PayoutSchedule);
}

/** The weekdays a weekly schedule may name, Monday first. */
export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;

export type Weekday = (typeof WEEKDAYS)[number];

export function isWeekday(value: unknown): value is Weekday {
  return (WEEKDAYS as readonly unknown[]).includes(value);
}

/** The weekday of a moment, in UTC: the day a weekly payout is made (feature 47). */
export function weekdayOf(at: Date): Weekday {
  return WEEKDAYS[(at.getUTCDay() + 6) % 7];
}
