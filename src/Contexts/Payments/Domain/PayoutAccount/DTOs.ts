/** The status the provider gives an account: `pending` until it says `enabled` or `disabled`. */
export const PAYOUT_ACCOUNT_STATUSES = ['pending', 'enabled', 'disabled'] as const;

export type PayoutAccountStatus = (typeof PAYOUT_ACCOUNT_STATUSES)[number];

export function isPayoutAccountStatus(value: unknown): value is PayoutAccountStatus {
  return typeof value === 'string' && (PAYOUT_ACCOUNT_STATUSES as readonly string[]).includes(value);
}

/** A payout account as it is kept: the provider's account id and onboarding link are fixed when it is opened; only its status changes. */
export interface PayoutAccountSnapshot {
  id: string;
  hostId: string;
  providerAccountId: string;
  status: PayoutAccountStatus;
  onboardingUrl: string;
  /** How the host is paid. `weekday` is set for a weekly schedule and null for a daily one (ADR 49). */
  schedule: PayoutSchedule;
  weekday: Weekday | null;
  version: number;
}

/** How a host is paid: once per booking when its stay has begun (`daily`, the default), or once a week on a weekday (ADR 49). */
export const PAYOUT_SCHEDULES = ['daily', 'weekly'] as const;

export type PayoutSchedule = (typeof PAYOUT_SCHEDULES)[number];

export function isPayoutSchedule(value: unknown): value is PayoutSchedule {
  return typeof value === 'string' && (PAYOUT_SCHEDULES as readonly string[]).includes(value);
}

/** The days of the week a weekly payout can fall on, Monday first, as the host names them. */
export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;

export type Weekday = (typeof WEEKDAYS)[number];

export function isWeekday(value: unknown): value is Weekday {
  return typeof value === 'string' && (WEEKDAYS as readonly string[]).includes(value);
}

/** The weekday of a day given as YYYY-MM-DD, in UTC (ADR 49): the day a weekly payout is made on. */
export function weekdayOf(day: string): Weekday {
  const index = new Date(`${day}T00:00:00Z`).getUTCDay();
  return WEEKDAYS[(index + 6) % 7] as Weekday;
}
