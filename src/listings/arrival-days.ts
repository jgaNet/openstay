import { isRecord, Problem } from './listing-description';

/** The days of the week, in the order they are listed: Monday first. */
export const DAYS_OF_WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type DayOfWeek = (typeof DAYS_OF_WEEK)[number];

export function isDayOfWeek(value: string): value is DayOfWeek {
  return (DAYS_OF_WEEK as readonly string[]).includes(value);
}

/**
 * The days a stay may start on (`checkInDays`) and end on (`checkOutDays`). Each is a non-empty list of days, kept in the
 * order of `DAYS_OF_WEEK`. Every day is allowed until a host sets them.
 */
export interface ArrivalDays {
  readonly checkInDays: readonly DayOfWeek[];
  readonly checkOutDays: readonly DayOfWeek[];
}

export const DEFAULT_ARRIVAL_DAYS: ArrivalDays = {
  checkInDays: DAYS_OF_WEEK,
  checkOutDays: DAYS_OF_WEEK,
};

/** The day of the week of a date written `YYYY-MM-DD`, in UTC. */
export function dayOfWeekOf(date: string): DayOfWeek {
  // getUTCDay counts from Sunday as 0; shifting by six makes Monday the first day.
  return DAYS_OF_WEEK[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7];
}

/**
 * Reads the arrival days from a request body: both lists, which the request replaces together. A body or list of the
 * wrong JSON type, or a day that is not a string, is a 400; a list that is empty, a name that is not a day of the week,
 * or a day named twice is a 422. The result of each list is in the order of `DAYS_OF_WEEK`, whatever the order sent.
 */
export function describeArrivalDays(body: unknown): ArrivalDays | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { checkInDays, checkOutDays } = body;
  const isListOfStrings = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every(day => typeof day === 'string');
  if (!isListOfStrings(checkInDays) || !isListOfStrings(checkOutDays)) {
    return { status: 400, error: 'checkInDays and checkOutDays must be lists of strings' };
  }
  const days = [
    ['checkInDays', checkInDays],
    ['checkOutDays', checkOutDays],
  ] as const;
  for (const [name, list] of days) {
    if (list.length === 0) {
      return { status: 422, error: `${name} must name at least one day` };
    }
    if (!list.every(isDayOfWeek)) {
      return { status: 422, error: `${name} must be days from: ${DAYS_OF_WEEK.join(', ')}` };
    }
    if (new Set(list).size !== list.length) {
      return { status: 422, error: `a day cannot be named twice in ${name}` };
    }
  }
  return {
    checkInDays: DAYS_OF_WEEK.filter(day => checkInDays.includes(day)),
    checkOutDays: DAYS_OF_WEEK.filter(day => checkOutDays.includes(day)),
  };
}
