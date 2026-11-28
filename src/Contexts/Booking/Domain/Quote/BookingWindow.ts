import { IResult, Result } from '@Architecture/Domain';

import { DAY_MS, nightOf, parseDay } from '@Contexts/Booking/Domain/Night';

import { NoticeTooShort, StartsTooFarAhead } from './QuoteExceptions';

/** The window a listing takes its stays in, as the listing states it: the notice a stay needs and how far ahead it may start, in days. */
export interface BookingWindowTerms {
  minNoticeDays: number;
  maxAdvanceDays: number;
}

/**
 * Whether a stay that starts on `checkIn` (YYYY-MM-DD) is inside the window, counted in whole days from the UTC day of
 * `at` to the check-in: at least the notice it needs, and no more days ahead than the listing takes. `at` is the moment
 * the quote is given or the search is made; it defaults to now, and a caller that knows the moment passes it.
 */
export function stayWithinWindow(
  window: BookingWindowTerms,
  checkIn: string,
  at: Date = new Date(),
): IResult<undefined> {
  const days = daysBetween(nightOf(at), checkIn);
  if (days < window.minNoticeDays) return Result.fail(new NoticeTooShort(days, window.minNoticeDays));
  if (days > window.maxAdvanceDays) return Result.fail(new StartsTooFarAhead(days, window.maxAdvanceDays));
  return Result.ok();
}

function daysBetween(from: string, to: string): number {
  return ((parseDay(to) as Date).getTime() - (parseDay(from) as Date).getTime()) / DAY_MS;
}
