import { IResult } from '@Architecture/Domain';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';

import { Hold } from './Hold';

/**
 * How a hold sits in its listing's calendar, a rule across the two aggregates: the calendar takes the hold's nights
 * until the hold's expiry, free for its traveller only, and gives them all back when the hold ends.
 */
export class HoldOnCalendar {
  /** The calendar takes the nights of a hold just placed, refused when one of them is not free at `at`. */
  static takeNights(calendar: ListingCalendar, hold: Hold, at: Date = new Date()): IResult<undefined> {
    return calendar.take(hold._id, hold.stay.nightList, { heldUntil: hold.expiresAt, heldFor: hold.travellerId, at });
  }

  /** The calendar frees every night the hold kept: it was released or used. Returns whether a night was freed. */
  static freeNights(calendar: ListingCalendar, hold: Hold): boolean {
    return calendar.release(hold._id);
  }
}
