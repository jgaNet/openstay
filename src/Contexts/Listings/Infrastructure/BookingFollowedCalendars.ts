import { IFollowedCalendars } from '@Contexts/Listings/Application/Ports/IFollowedCalendars';
import { IOutsideCalendarQueries } from '@Contexts/Booking/Domain/Calendar/Ports/IOutsideCalendarQueries';

/**
 * Answers Listings' IFollowedCalendars from Booking's read model: whether the listing's calendar follows an outside calendar. Booking owns
 * the calendars; this is the only place Listings reads them (the calendar-sync-health storm).
 */
export class BookingFollowedCalendars implements IFollowedCalendars {
  constructor(private readonly calendars: IOutsideCalendarQueries) {}

  async followsOutsideCalendars(listingId: string): Promise<boolean> {
    return this.calendars.followsOutsideCalendars(listingId);
  }
}
