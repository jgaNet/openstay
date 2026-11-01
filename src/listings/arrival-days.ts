import { Refusal } from '../errors';

/** The days of the week, from Monday to Sunday: the order a listing reads them in. */
export const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type Day = (typeof DAYS)[number];

/**
 * The days of the week on which a stay may start (`checkInDays`) and on which it may end (`checkOutDays`). Each is a
 * non-empty list in the order of `DAYS`. Until a host sets them, every day is allowed.
 */
export interface ArrivalDays {
  checkInDays: Day[];
  checkOutDays: Day[];
}

/** The days as a host sends them, before they are checked. */
export interface ArrivalDaysInput {
  checkInDays: readonly string[];
  checkOutDays: readonly string[];
}

export const DEFAULT_ARRIVAL_DAYS: ArrivalDays = { checkInDays: [...DAYS], checkOutDays: [...DAYS] };

/** Checks one list of days: non-empty, each one of `DAYS`, none named twice. Returns it in the order of `DAYS`. */
function checkDays(input: readonly string[], name: string): Day[] {
  if (input.length === 0) {
    throw new Refusal(422, `the ${name} are a non-empty list of days`);
  }
  const named = new Set<string>();
  for (const day of input) {
    if (!DAYS.some(known => known === day)) {
      throw new Refusal(422, `the days are from ${DAYS.join(', ')}, not ${String(day)}`);
    }
    if (named.has(day)) {
      throw new Refusal(422, `the day ${day} is named more than once`);
    }
    named.add(day);
  }
  return DAYS.filter(day => named.has(day));
}

/** Checks the days a host declares for a listing's stays. Returns them in the order of `DAYS`. A failing list is a 422. */
export function checkArrivalDays({ checkInDays, checkOutDays }: ArrivalDaysInput): ArrivalDays {
  return {
    checkInDays: checkDays(checkInDays, 'check-in days'),
    checkOutDays: checkDays(checkOutDays, 'check-out days'),
  };
}

/** The day of the week of the UTC midnight `time`, as a name. */
export function dayNameOf(time: number): Day {
  return DAYS[(new Date(time).getUTCDay() + 6) % 7];
}
