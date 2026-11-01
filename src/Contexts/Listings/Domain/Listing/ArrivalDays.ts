import { ValueObject, IResult, Result } from '@Architecture/Domain';

import { NoArrivalDays, UnknownArrivalDay } from '@Contexts/Listings/Domain/Listing/ListingExceptions';

/** The days of the week, in the order a listing states them. */
export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;

export type Weekday = (typeof WEEKDAYS)[number];

/** The weekdays a stay may start on and the weekdays it may end on, each in the order monday … sunday. */
export interface ArrivalDaysFields {
  checkInDays: Weekday[];
  checkOutDays: Weekday[];
}

/** The days a listing's stays may start and end on (ADR 22). Every day is allowed until the host sets them. */
export class ArrivalDays extends ValueObject<ArrivalDaysFields> {
  static defaults(): ArrivalDays {
    return new ArrivalDays({ checkInDays: [...WEEKDAYS], checkOutDays: [...WEEKDAYS] });
  }

  /**
   * Each list is a non-empty set of weekdays, named in full and in lower case. A repeated day is kept once, and the
   * list is kept in the order monday … sunday, whatever order it was given in.
   */
  static create({
    checkInDays,
    checkOutDays,
  }: {
    checkInDays: string[];
    checkOutDays: string[];
  }): IResult<ArrivalDays> {
    const checkIn = days(checkInDays);
    if (checkIn.isFailure()) return checkIn;
    const checkOut = days(checkOutDays);
    if (checkOut.isFailure()) return checkOut;

    return Result.ok(new ArrivalDays({ checkInDays: checkIn.data, checkOutDays: checkOut.data }));
  }

  private constructor(fields: ArrivalDaysFields) {
    super(fields);
  }

  get details(): ArrivalDaysFields {
    return this.value;
  }

  protected equalsValue(a: ArrivalDaysFields, b: ArrivalDaysFields): boolean {
    return sameDays(a.checkInDays, b.checkInDays) && sameDays(a.checkOutDays, b.checkOutDays);
  }
}

function days(given: string[]): IResult<Weekday[]> {
  if (!Array.isArray(given) || given.length === 0) return Result.fail(new NoArrivalDays());
  for (const day of given) {
    if (!(WEEKDAYS as readonly string[]).includes(day)) return Result.fail(new UnknownArrivalDay());
  }
  return Result.ok(WEEKDAYS.filter(day => given.includes(day)));
}

function sameDays(a: readonly Weekday[], b: readonly Weekday[]): boolean {
  return a.length === b.length && a.every((day, i) => day === b[i]);
}
