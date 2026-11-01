import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { ArrivalDaysInvalid } from '@Contexts/Listings/Domain/Listing/ArrivalDaysExceptions';

/** The days of the week, in the order a week starts on: a stay's check-in and check-out fall on one of them. */
export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;

export type Weekday = (typeof WEEKDAYS)[number];

/** The arrival days as the request sent them: the days a stay may start on, and the days it may end on. */
export interface ArrivalDaysFields {
  checkInDays: string[];
  checkOutDays: string[];
}

/**
 * The weekdays on which a stay at a listing may start (check-in) and on which it may end (check-out). Each is a
 * non-empty set of the seven days, and every day is allowed until its host sets them. Valid by construction: `from`
 * refuses a day outside the seven and an empty list, and keeps each list once, in the order of the week.
 */
export class ArrivalDays extends ValueObject<{ checkInDays: Weekday[]; checkOutDays: Weekday[] }> {
  private constructor(value: { checkInDays: Weekday[]; checkOutDays: Weekday[] }) {
    super(value);
  }

  /** The arrival days a listing has until its host sets them: every day, in and out. */
  static defaults(): ArrivalDays {
    return new ArrivalDays({ checkInDays: [...WEEKDAYS], checkOutDays: [...WEEKDAYS] });
  }

  /** Checks the days a host sent, or a stored set, and makes the value object if they are allowed. */
  static from(raw: ArrivalDaysFields): IResult<ArrivalDays> {
    const checkInDays = weekdaySet(raw.checkInDays);
    const checkOutDays = weekdaySet(raw.checkOutDays);
    if (!checkInDays || !checkOutDays) return Result.fail(new ArrivalDaysInvalid(raw));
    return Result.ok(new ArrivalDays({ checkInDays, checkOutDays }));
  }

  get checkInDays(): Weekday[] {
    return [...this.value.checkInDays];
  }

  get checkOutDays(): Weekday[] {
    return [...this.value.checkOutDays];
  }

  protected equalsValue(
    a: { checkInDays: Weekday[]; checkOutDays: Weekday[] },
    b: { checkInDays: Weekday[]; checkOutDays: Weekday[] },
  ): boolean {
    return sameDays(a.checkInDays, b.checkInDays) && sameDays(a.checkOutDays, b.checkOutDays);
  }
}

/** The days, each once and in the order of the week, or undefined when the list is not a non-empty list of weekdays. */
function weekdaySet(days: unknown): Weekday[] | undefined {
  if (!Array.isArray(days) || days.length === 0) return undefined;
  if (!days.every(day => (WEEKDAYS as readonly unknown[]).includes(day))) return undefined;
  return WEEKDAYS.filter(weekday => days.includes(weekday));
}

function sameDays(a: Weekday[], b: Weekday[]): boolean {
  return a.length === b.length && a.every((day, index) => day === b[index]);
}
