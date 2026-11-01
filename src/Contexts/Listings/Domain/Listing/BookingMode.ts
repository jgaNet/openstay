import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { BookingModeInvalid } from '@Contexts/Listings/Domain/Listing/BookingModeExceptions';

/** The booking modes a host may choose, as the request names them. */
export const BOOKING_MODES = ['instant', 'request'] as const;

export type BookingModeName = (typeof BOOKING_MODES)[number];

/**
 * How a listing's bookings are confirmed: `instant`, at once, or `request`, when the host accepts or declines each one.
 * A listing is `instant` until its host says otherwise. Valid by construction: one of the two names, and nothing else.
 */
export class BookingMode extends ValueObject<{ mode: BookingModeName }> {
  private constructor(value: { mode: BookingModeName }) {
    super(value);
  }

  /** The mode a listing has until its host chooses one: instant. */
  static instant(): BookingMode {
    return new BookingMode({ mode: 'instant' });
  }

  /** Checks the mode a host sent, or a stored one, and makes the value object if it is one of the two names. */
  static from(raw: string): IResult<BookingMode> {
    const mode = BOOKING_MODES.find(candidate => candidate === raw);
    if (mode === undefined) return Result.fail(new BookingModeInvalid({ mode: raw }));
    return Result.ok(new BookingMode({ mode }));
  }

  get mode(): BookingModeName {
    return this.value.mode;
  }

  protected equalsValue(a: { mode: BookingModeName }, b: { mode: BookingModeName }): boolean {
    return a.mode === b.mode;
  }
}
