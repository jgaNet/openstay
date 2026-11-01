import { IResult, Result } from '@Architecture/Domain';

import { parseDay } from '@Contexts/Booking/Domain/Night';

import { CheckInDayNotAllowed, CheckOutDayNotAllowed } from './QuoteExceptions';

/** The weekdays a listing takes stays on, as the listing states them: the days a stay may start on and may end on. */
export interface ArrivalDaysTerms {
  checkInDays: string[];
  checkOutDays: string[];
}

/** The weekday names, by `Date#getUTCDay()`: 0 is sunday. */
const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/**
 * Whether a stay from `checkIn` to `checkOut` (both YYYY-MM-DD) starts and ends on days the listing allows: the
 * check-in's weekday must be one of its check-in days, and the check-out's one of its check-out days. The weekday is
 * that of the date in UTC, as every date of a stay is.
 */
export function staysOnArrivalDays(days: ArrivalDaysTerms, checkIn: string, checkOut: string): IResult<undefined> {
  const start = weekdayOf(checkIn);
  if (!days.checkInDays.includes(start)) return Result.fail(new CheckInDayNotAllowed(checkIn, start));

  const end = weekdayOf(checkOut);
  if (!days.checkOutDays.includes(end)) return Result.fail(new CheckOutDayNotAllowed(checkOut, end));

  return Result.ok();
}

function weekdayOf(day: string): string {
  return WEEKDAY_NAMES[(parseDay(day) as Date).getUTCDay()];
}
