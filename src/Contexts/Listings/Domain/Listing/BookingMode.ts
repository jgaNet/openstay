import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { UnknownBookingMode } from '@Contexts/Listings/Domain/Listing/ListingExceptions';

export const BOOKING_MODES = ['instant', 'request'] as const;
export type BookingModeName = (typeof BOOKING_MODES)[number];
export type BookingModeValue = { bookingMode: BookingModeName };

/**
 * How a listing is booked (storm request-to-book): `instant`, a booking confirmed at once, or `request`,
 * a request its host accepts or declines. `instant` until its host says otherwise.
 */
export class BookingMode extends ValueObject<BookingModeValue> {
  static readonly DEFAULT: BookingModeValue = { bookingMode: 'instant' };

  static create(mode: unknown): IResult<BookingMode> {
    if (typeof mode !== 'string' || !(BOOKING_MODES as readonly string[]).includes(mode)) {
      return Result.fail(new UnknownBookingMode(mode));
    }
    return Result.ok(new BookingMode({ bookingMode: mode as BookingModeName }));
  }

  protected equalsValue(a: BookingModeValue, b: BookingModeValue): boolean {
    return a.bookingMode === b.bookingMode;
  }
}
