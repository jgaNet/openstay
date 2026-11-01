import { ListingCalendar } from '@Contexts/Booking/Domain/ListingCalendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';

const range = (from: string, to: string): NightRange => {
  const made = NightRange.from({ from, to });
  if (made.isFailure()) throw made.error;
  return made.data;
};

const at = (time: string) => new Date(`2030-05-01T${time}Z`);

describe('ListingCalendar holds', () => {
  it('holds the nights of a request until its hold ends, then they are free, held or not yet released', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });
    calendar.takeNights('request-1', range('2030-06-01', '2030-06-03'), at('10:00:00'), at('11:00:00'));

    const during = calendar.takeNights('request-2', range('2030-06-02', '2030-06-04'), at('10:59:00'));
    expect(during.isFailure() && during.error.type).toBe('NightTaken');

    const after = calendar.takeNights('request-2', range('2030-06-02', '2030-06-04'), at('11:00:00'));
    expect(after.isSuccess()).toBe(true);
    expect(calendar.toSnapshot().takenNights).toEqual([
      { night: '2030-06-01', bookingId: 'request-1', heldUntil: '2030-05-01T11:00:00.000Z' },
      { night: '2030-06-02', bookingId: 'request-2', heldUntil: undefined },
      { night: '2030-06-03', bookingId: 'request-2', heldUntil: undefined },
    ]);
  });

  it('releases only the nights a booking still holds, and records them once', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });
    calendar.takeNights('request-1', range('2030-06-01', '2030-06-03'), at('10:00:00'), at('11:00:00'));
    calendar.takeNights('request-2', range('2030-06-03', '2030-06-05'), at('10:00:00'));
    calendar.pullDomainEvents();

    expect(calendar.releaseNights('request-1').isSuccess()).toBe(true);
    expect(calendar.releaseNights('request-1').isSuccess()).toBe(true);

    expect(calendar.toSnapshot().takenNights.map(night => night.bookingId)).toEqual(['request-2', 'request-2']);
    expect(calendar.pullDomainEvents().map(event => event.payload)).toEqual([
      { listingId: 'listing-1', bookingId: 'request-1', nights: ['2030-06-01', '2030-06-02'] },
    ]);
  });

  it('refuses a block over a night a request holds, and a block after its hold ends frees the night for the host', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });
    calendar.takeNights('request-1', range('2030-06-01', '2030-06-02'), at('10:00:00'), at('11:00:00'));

    const held = calendar.blockNights(range('2030-06-01', '2030-06-02'), at('10:30:00'));
    expect(held.isFailure() && held.error.type).toBe('NightIsBooked');

    expect(calendar.blockNights(range('2030-06-01', '2030-06-02'), at('11:00:00')).isSuccess()).toBe(true);
    expect(calendar.toSnapshot()).toMatchObject({ blockedNights: ['2030-06-01'], takenNights: [] });
  });

  it('keeps the end of a hold through its snapshot', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });
    calendar.takeNights('request-1', range('2030-06-01', '2030-06-02'), at('10:00:00'), at('11:00:00'));

    const rebuilt = ListingCalendar.fromSnapshot({ ...calendar.toSnapshot(), version: 2 });

    expect(rebuilt.toSnapshot().takenNights).toEqual([
      { night: '2030-06-01', bookingId: 'request-1', heldUntil: '2030-05-01T11:00:00.000Z' },
    ]);
  });
});
