import { Clock } from '@Architecture/Application';

const DAY_MS = 86_400_000;

/**
 * Port Ouvert's time, as every context is given it: a function of the instant, never the machine's clock read in a business rule.
 * A handler takes its clock as a parameter, so a test gives a fixed day (ADR 59). It is the building blocks' `Clock`
 * (DOMAIN-ONE-CLOCK), named here too for the contexts that import it from the shared kernel.
 */
export type { Clock };

/** The time `machine` reads plus `offsetDays` days (`CLOCK_OFFSET_DAYS`, 0 when not set): the wiring passes the system clock. */
export function openStayClock(offsetDays: number, machine: Clock): Clock {
  return () => new Date(machine().getTime() + offsetDays * DAY_MS);
}

/** The day of an instant, as Port Ouvert writes a date: `YYYY-MM-DD`, in UTC. */
export function dayOf(at: Date): string {
  return at.toISOString().slice(0, 10);
}
