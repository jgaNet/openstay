import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { Stay } from '@Contexts/Booking/Domain/Search/Search';
import { nightsFrom } from '@Contexts/Booking/Domain/Night';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

/**
 * Answers the search whether a listing's calendar gives every night of a stay, from the calendars Booking keeps.
 * A listing with no calendar has no night blocked, so it gives every night.
 */
export class CalendarsOfListings implements IListingCalendars {
  constructor(private readonly calendars: IListingCalendarRepository) {}

  async canGiveEveryNight(listingId: string, stay: Stay, at: Date): Promise<boolean> {
    const calendar = await this.calendars.findByListing(listingId);
    return calendar ? calendar.givesEveryNight(nightsFrom(stay.checkIn, stay.nights), at) : true;
  }
}
