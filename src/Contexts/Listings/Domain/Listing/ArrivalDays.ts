import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidArrivalDays, UnknownWeekday } from './ListingExceptions';

/** The seven days of the week, from Monday, the order a calendar lists them in. */
export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface ArrivalDaysDetails {
  /** The weekdays a stay may start on, in the order of the week. */
  checkInDays: Weekday[];
  /** The weekdays a stay may end on, in the order of the week. */
  checkOutDays: Weekday[];
}

/**
 * The weekdays a listing takes its stays on: the days a stay may start on and the days it may end on. Each is a
 * non-empty list of weekdays, validated as a whole: every name is one of the seven, and an empty list is refused. A
 * repeated day is kept once, and the days are kept in the order of the week. Every day is allowed until the host sets
 * them. Which quote falls on a day the listing does not allow is Booking's rule, decided by the quote.
 */
export class ArrivalDays extends ValueObject<ArrivalDaysDetails> {
  static create(raw: { checkInDays: unknown; checkOutDays: unknown }): IResult<ArrivalDays> {
    const checkInDays = weekdaysOf(raw.checkInDays);
    if (checkInDays.isFailure()) return Result.fail(checkInDays.error);
    const checkOutDays = weekdaysOf(raw.checkOutDays);
    if (checkOutDays.isFailure()) return Result.fail(checkOutDays.error);

    return Result.ok(new ArrivalDays({ checkInDays: checkInDays.data, checkOutDays: checkOutDays.data }));
  }

  /** The days a listing takes until its host sets them: every day, for a start and for an end. */
  static unset(): ArrivalDays {
    return new ArrivalDays({ checkInDays: [...WEEKDAYS], checkOutDays: [...WEEKDAYS] });
  }

  get checkInDays(): Weekday[] {
    return [...this.value.checkInDays];
  }

  get checkOutDays(): Weekday[] {
    return [...this.value.checkOutDays];
  }

  protected equalsValue(a: ArrivalDaysDetails, b: ArrivalDaysDetails): boolean {
    return sameDays(a.checkInDays, b.checkInDays) && sameDays(a.checkOutDays, b.checkOutDays);
  }
}

function weekdaysOf(raw: unknown): IResult<Weekday[]> {
  if (!Array.isArray(raw) || raw.length === 0) return Result.fail(new InvalidArrivalDays(raw));
  for (const each of raw) {
    if (!(WEEKDAYS as readonly unknown[]).includes(each)) return Result.fail(new UnknownWeekday(each));
  }
  return Result.ok(WEEKDAYS.filter(day => raw.includes(day)));
}

function sameDays(a: Weekday[], b: Weekday[]): boolean {
  return a.length === b.length && a.every((day, i) => day === b[i]);
}
