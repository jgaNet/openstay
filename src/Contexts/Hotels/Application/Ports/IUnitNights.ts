import { NightState } from '@Contexts/Hotels/Domain/Nights';

/**
 * Whether each night of each unit is free, booked or blocked at `at`, as each unit's calendar says it: Booking's fact, asked in Hotels'
 * words through this port Hotels owns, answered by an adapter over Booking's calendars (ADR 23, ADR 109). Never a counter: the calendar
 * of a listing is the one rule of what a night is.
 */
export interface IUnitNights {
  /** By unit, the state of each night, in the order of `nights`; a unit whose listing has no calendar has every night free. */
  statesOf(unitIds: string[], nights: string[], at: Date): Promise<Map<string, NightState[]>>;
}
