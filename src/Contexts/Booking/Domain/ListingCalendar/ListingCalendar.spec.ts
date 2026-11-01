import { ListingCalendar } from '@Contexts/Booking/Domain/ListingCalendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';

const range = (from: string, to: string): NightRange => {
  const made = NightRange.from({ from, to });
  if (made.isFailure()) throw made.error;
  return made.data;
};

describe('ListingCalendar', () => {
  it('starts with no night blocked, and blocks the nights of a range', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });

    const blocked = calendar.blockNights(range('2027-03-01', '2027-03-03'));

    expect(blocked.isSuccess()).toBe(true);
    expect(calendar.toSnapshot().blockedNights).toEqual(['2027-03-01', '2027-03-02']);
  });

  it('records only the nights that were free until now, so a block that changes nothing records nothing', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });
    calendar.blockNights(range('2027-03-01', '2027-03-03'));
    calendar.blockNights(range('2027-03-01', '2027-03-03'));
    calendar.blockNights(range('2027-03-02', '2027-03-04'));

    const events = calendar.pullDomainEvents();

    expect(calendar.toSnapshot().blockedNights).toEqual(['2027-03-01', '2027-03-02', '2027-03-03']);
    expect(events.map(event => event.payload)).toEqual([
      { listingId: 'listing-1', nights: ['2027-03-01', '2027-03-02'] },
      { listingId: 'listing-1', nights: ['2027-03-03'] },
    ]);
  });

  it('frees the nights of a range that are blocked, and changes nothing for a night that is not', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });
    calendar.blockNights(range('2027-03-01', '2027-03-03'));

    calendar.unblockNights(range('2027-03-02', '2027-03-05'));
    calendar.unblockNights(range('2027-04-01', '2027-04-02'));

    expect(calendar.toSnapshot().blockedNights).toEqual(['2027-03-01']);
  });

  it('is rebuilt from its snapshot with the version it was read at', () => {
    const calendar = ListingCalendar.fromSnapshot({
      id: 'calendar-1',
      listingId: 'listing-1',
      blockedNights: ['2027-03-01'],
      takenNights: [{ night: '2027-03-05', bookingId: 'booking-1' }],
      version: 4,
    });

    expect(calendar.toSnapshot()).toEqual({
      id: 'calendar-1',
      listingId: 'listing-1',
      blockedNights: ['2027-03-01'],
      takenNights: [{ night: '2027-03-05', bookingId: 'booking-1' }],
      version: 4,
    });
  });

  it('refuses to take a night the host blocked, and to take a night twice; a booked night cannot be blocked', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });
    calendar.blockNights(range('2027-03-01', '2027-03-02'));
    expect(calendar.takeNights('booking-1', range('2027-03-01', '2027-03-03')).isFailure()).toBe(true);
    expect(calendar.toSnapshot().takenNights).toEqual([]);

    expect(calendar.takeNights('booking-1', range('2027-03-02', '2027-03-04')).isFailure()).toBe(false);
    expect(calendar.takeNights('booking-2', range('2027-03-03', '2027-03-04')).isFailure()).toBe(true);
    expect(calendar.blockNights(range('2027-03-03', '2027-03-04')).isFailure()).toBe(true);
    expect(calendar.toSnapshot().takenNights).toEqual([
      { night: '2027-03-02', bookingId: 'booking-1' },
      { night: '2027-03-03', bookingId: 'booking-1' },
    ]);
  });
});
