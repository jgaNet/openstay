import { ListingCalendar } from '@Contexts/Booking/Domain/ListingCalendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';

const range = (from: string, to: string): NightRange => {
  const made = NightRange.from({ from, to });
  if (made.isFailure()) throw made.error;
  return made.data;
};

describe('ListingCalendar, when a booking moves its dates', () => {
  it('frees only the nights the new stay does not keep, and takes only the new ones', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });
    calendar.takeNights('booking-1', range('2030-06-10', '2030-06-13'));
    calendar.pullDomainEvents();

    const moved = calendar.changeNights('booking-1', range('2030-06-12', '2030-06-15'));

    expect(moved.isSuccess()).toBe(true);
    expect(calendar.toSnapshot().takenNights.map(taken => taken.night)).toEqual([
      '2030-06-12',
      '2030-06-13',
      '2030-06-14',
    ]);
    expect(calendar.pullDomainEvents().map(event => event.payload)).toEqual([
      { listingId: 'listing-1', bookingId: 'booking-1', nights: ['2030-06-10', '2030-06-11'] },
      { listingId: 'listing-1', bookingId: 'booking-1', nights: ['2030-06-13', '2030-06-14'] },
    ]);
  });

  it('refuses a new night another booking holds, or the host blocked, and changes nothing', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });
    calendar.takeNights('booking-1', range('2030-06-10', '2030-06-12'));
    calendar.takeNights('booking-2', range('2030-06-14', '2030-06-16'));
    calendar.blockNights(range('2030-06-20', '2030-06-21'));

    const taken = calendar.changeNights('booking-1', range('2030-06-12', '2030-06-15'));
    const blocked = calendar.changeNights('booking-1', range('2030-06-19', '2030-06-21'));

    expect(taken.error).toMatchObject({ type: 'NightTaken' });
    expect(blocked.error).toMatchObject({ type: 'NightBlocked' });
    expect(calendar.toSnapshot().takenNights.map(taken => taken.night)).toEqual([
      '2030-06-10',
      '2030-06-11',
      '2030-06-14',
      '2030-06-15',
    ]);
  });

  it('counts the nights the booking already holds as its own, and names the unavailable nights of a new stay', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });
    calendar.takeNights('booking-1', range('2030-06-10', '2030-06-12'));
    calendar.takeNights('booking-2', range('2030-06-14', '2030-06-15'));
    calendar.blockNights(range('2030-06-20', '2030-06-21'));

    expect(calendar.unavailableFor('booking-1', range('2030-06-10', '2030-06-15'))).toEqual(['2030-06-14']);
    expect(calendar.unavailableFor('booking-1', range('2030-06-19', '2030-06-21'))).toEqual(['2030-06-20']);
  });
});
