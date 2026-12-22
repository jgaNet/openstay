import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { JourneyDatesInput, JourneyDatesValue } from './DTOs';
import { InvalidJourneyDates } from './JourneyExceptions';

/** Whether a text is a real day, YYYY-MM-DD. */
const isDay = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

/** The nights wanted: two real days, YYYY-MM-DD, the departure after the arrival. */
export class JourneyDates extends ValueObject<JourneyDatesValue> {
  private constructor(value: JourneyDatesValue) {
    super(value);
  }

  static create(input: JourneyDatesInput): IResult<JourneyDates> {
    const { checkIn, checkOut } = input;
    if (!isDay(checkIn) || !isDay(checkOut) || checkOut <= checkIn) {
      return Result.fail(new InvalidJourneyDates(checkIn, checkOut));
    }
    return Result.ok(new JourneyDates({ checkIn, checkOut }));
  }

  protected equalsValue(a: JourneyDatesValue, b: JourneyDatesValue): boolean {
    return a.checkIn === b.checkIn && a.checkOut === b.checkOut;
  }
}
