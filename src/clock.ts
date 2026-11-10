/** The length of a day in milliseconds, as the clock counts it. */
const CLOCK_DAY_MS = 86_400_000;

/** The days the OpenStay clock is moved ahead of the machine's time when `CLOCK_OFFSET_DAYS` is not set. */
export const DEFAULT_CLOCK_OFFSET_DAYS = 0;

/** The days the OpenStay clock is moved from the machine's time: every server sharing a database runs with the same offset. */
let offsetDays = DEFAULT_CLOCK_OFFSET_DAYS;

/** Checks a clock offset: a whole number of days, negative, zero or positive. Returns it. */
export function checkClockOffset(days: number): number {
  if (!Number.isSafeInteger(days)) {
    throw new Error('CLOCK_OFFSET_DAYS is a whole number of days');
  }
  return days;
}

/** Sets the offset of the OpenStay clock (see `clockNow`). Called once when the application is built. */
export function setClockOffsetDays(days: number): void {
  offsetDays = checkClockOffset(days);
}

/**
 * OpenStay's time, in milliseconds: the machine's time moved by the offset in days. Every date and deadline OpenStay reads or
 * records is read from here. The machine's own time is kept only where a request says so: the age of a provider's webhook
 * signature, and the two-factor codes of sign-in.
 */
export function clockNow(): number {
  return Date.now() + offsetDays * CLOCK_DAY_MS;
}

/** OpenStay's time as the text the timestamp columns hold: ISO 8601, in UTC, with milliseconds. */
export function clockIso(): string {
  return new Date(clockNow()).toISOString();
}
