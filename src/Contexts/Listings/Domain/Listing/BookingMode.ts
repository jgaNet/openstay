import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidBookingMode } from './ListingExceptions';

export type BookingModeName = 'instant' | 'request';

/**
 * How a listing is booked: `instant`, a stay confirmed at once, or `request`, a stay the host decides on. A listing is
 * `instant` until its host says otherwise. The value is validated as a whole, so a mode it does not hold is refused.
 */
export class BookingMode extends ValueObject<{ mode: BookingModeName }> {
  static readonly MODES: readonly BookingModeName[] = ['instant', 'request'];

  static create(raw: unknown): IResult<BookingMode> {
    if (!BookingMode.MODES.includes(raw as BookingModeName)) return Result.fail(new InvalidBookingMode(raw));
    return Result.ok(new BookingMode({ mode: raw as BookingModeName }));
  }

  /** The mode a listing has until its host sets one. */
  static unset(): BookingMode {
    return new BookingMode({ mode: 'instant' });
  }

  get name(): BookingModeName {
    return this.value.mode;
  }

  protected equalsValue(a: { mode: BookingModeName }, b: { mode: BookingModeName }): boolean {
    return a.mode === b.mode;
  }
}
