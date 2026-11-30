import { Id, Result } from '@Architecture/Domain';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

import { CalendarNightsOfListings } from './CalendarNightsOfListings';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const host = { id: new Id('owner-1'), managesOrganisation: false };

describe('CalendarNightsOfListings (the hotels storm)', () => {
  it('says each night free, booked (a booking or a live hold) or blocked, as the calendar reads it, and free with no calendar', async () => {
    const calendar = ListingCalendar.create({ listingId: 'unit-1', hostId: new Id('owner-1') });
    calendar.block(host, NightRange.create({ from: '2027-03-01', to: '2027-03-02' }).data as NightRange, NOW);
    calendar.take(new Id('booking-1'), ['2027-03-02'], { at: NOW });
    calendar.take(new Id('hold-1'), ['2027-03-03'], { at: NOW, heldUntil: new Date(NOW.getTime() + 60_000) });
    calendar.take(new Id('hold-2'), ['2027-03-04'], { at: NOW, heldUntil: new Date(NOW.getTime() - 60_000) });
    const calendars = {
      findByListing: async (id: string) => (id === 'unit-1' ? calendar : null),
      save: async () => Result.ok(undefined),
    } as unknown as IListingCalendarRepository;

    const nights = ['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04'];
    expect(await new CalendarNightsOfListings(calendars).nightStatesOf(['unit-1', 'unit-2'], nights, NOW)).toEqual([
      {
        listingId: 'unit-1',
        nights: [
          { date: '2027-03-01', state: 'blocked' },
          { date: '2027-03-02', state: 'booked' },
          { date: '2027-03-03', state: 'booked' },
          { date: '2027-03-04', state: 'free' },
        ],
      },
      { listingId: 'unit-2', nights: nights.map(date => ({ date, state: 'free' })) },
    ]);
  });
});
