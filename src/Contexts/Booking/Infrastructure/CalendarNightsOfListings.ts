import { ListingNightStates } from '@Contexts/Booking/Domain/Calendar/CalendarReadModels';
import { ICalendarNightQueries } from '@Contexts/Booking/Domain/Calendar/Ports/ICalendarNightQueries';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

/**
 * Answers what each night of some listings is, from the calendars Booking keeps and their own reading of a night: a night is blocked
 * when the calendar's host or an outside calendar keeps it (it is not one a booking may take), free when a traveller may book it at
 * `at`, and booked otherwise — taken by a confirmed booking, or held by a request or a traveller's hold still running. A listing with no
 * calendar has every night free. Nothing is changed: the calendars are read, never saved.
 */
export class CalendarNightsOfListings implements ICalendarNightQueries {
  constructor(private readonly calendars: IListingCalendarRepository) {}

  async nightStatesOf(listingIds: string[], nights: string[], at: Date): Promise<ListingNightStates[]> {
    const answers: ListingNightStates[] = [];
    for (const listingId of listingIds) {
      const calendar = await this.calendars.findByListing(listingId);
      if (!calendar) {
        answers.push({ listingId, nights: nights.map(date => ({ date, state: 'free' })) });
        continue;
      }
      const availability = calendar.availability(nights, at);
      answers.push({
        listingId,
        nights: availability.map(({ date, available }) => ({
          date,
          state: available ? 'free' : calendar.occupancy([date]).notBlocked === 0 ? 'blocked' : 'booked',
        })),
      });
    }
    return answers;
  }
}
