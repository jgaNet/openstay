const DAY_MS = 86_400_000;

/**
 * OpenStay's time, as every context is given it: a function of the instant, never the machine's clock read in a business rule.
 * A handler takes its clock as a parameter, so a test gives a fixed day (ADR 59).
 */
export type Clock = () => Date;

/** The machine's time plus `offsetDays` days (`CLOCK_OFFSET_DAYS`, 0 when not set). */
export function openStayClock(offsetDays: number): Clock {
  return () => new Date(Date.now() + offsetDays * DAY_MS);
}

/** The day of an instant, as OpenStay writes a date: `YYYY-MM-DD`, in UTC. */
export function dayOf(at: Date): string {
  return at.toISOString().slice(0, 10);
}
