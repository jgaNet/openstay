import { IResult } from '@Architecture/Domain';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { Hold } from '@Contexts/Booking/Domain/Hold/Hold';

/**
 * The rule that spans a hold and the calendar of its listing (ADR 24): a hold takes its nights in the calendar under its own id,
 * until its time, and gives them up when it ends. The calendar decides whether the nights are free; the hold decides whether it
 * still runs. Both are saved by the handler in the same transaction.
 */
export class HoldOnCalendar {
  /** Takes the hold's nights until its time: refused, and nothing taken, when one of them is not free. */
  static place({ hold, calendar, at }: { hold: Hold; calendar: ListingCalendar; at: string }): IResult<unknown> {
    return calendar.takeNights({ bookingId: hold._id.value, range: hold.stay, holdUntil: hold.expiresAt, at });
  }

  /** Gives up the nights the hold took, and only those. */
  static unplace({ hold, calendar }: { hold: Hold; calendar: ListingCalendar }): void {
    calendar.releaseNights({ bookingId: hold._id.value, range: hold.stay });
  }
}
