import { ListingCalendar } from '@Contexts/Booking/Domain/ListingCalendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';

const range = (from: string, to: string): NightRange => {
  const made = NightRange.from({ from, to });
  if (made.isFailure()) throw made.error;
  return made.data;
};

const at = (time: string) => new Date(`2030-05-01T${time}Z`);

describe('ListingCalendar holds of a traveller', () => {
  it('refuses the nights of a hold to anyone else, and to a booking of the holder only when they are not theirs', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });
    calendar.holdNights('hold-1', 'traveller-1', range('2030-06-01', '2030-06-03'), at('11:00:00'), at('10:00:00'));

    const someoneElse = calendar.takeNights('booking-2', range('2030-06-02', '2030-06-04'), at('10:30:00'));
    expect(someoneElse.isFailure() && someoneElse.error.type).toBe('NightTaken');

    const holdersOwn = calendar.takeNights(
      'booking-1',
      range('2030-06-02', '2030-06-04'),
      at('10:30:00'),
      undefined,
      'traveller-1',
    );
    expect(holdersOwn.isSuccess()).toBe(true);
    expect(calendar.toSnapshot().takenNights).toEqual([
      { night: '2030-06-01', bookingId: 'hold-1', heldUntil: '2030-05-01T11:00:00.000Z', holderId: 'traveller-1' },
      { night: '2030-06-02', bookingId: 'booking-1', heldUntil: undefined, holderId: undefined },
      { night: '2030-06-03', bookingId: 'booking-1', heldUntil: undefined, holderId: undefined },
    ]);
  });

  it('refuses a hold over nights a hold holds, one of the same traveller included, until that hold has run out', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });
    calendar.holdNights('hold-1', 'traveller-1', range('2030-06-01', '2030-06-03'), at('11:00:00'), at('10:00:00'));

    const again = calendar.holdNights(
      'hold-2',
      'traveller-1',
      range('2030-06-02', '2030-06-04'),
      at('11:30:00'),
      at('10:30:00'),
    );
    expect(again.isFailure() && again.error.type).toBe('NightTaken');

    const later = calendar.holdNights(
      'hold-2',
      'traveller-1',
      range('2030-06-02', '2030-06-04'),
      at('12:00:00'),
      at('11:00:00'),
    );
    expect(later.isSuccess()).toBe(true);
  });

  it('frees the nights of a hold when it is released, and names only the nights it still held', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1' });
    calendar.holdNights('hold-1', 'traveller-1', range('2030-06-01', '2030-06-03'), at('11:00:00'), at('10:00:00'));
    calendar.pullDomainEvents();

    expect(calendar.releaseNights('hold-1').isSuccess()).toBe(true);
    expect(calendar.toSnapshot().takenNights).toEqual([]);
    expect(calendar.pullDomainEvents().map(event => event.payload)).toEqual([
      expect.objectContaining({ bookingId: 'hold-1', nights: ['2030-06-01', '2030-06-02'] }),
    ]);
  });
});
