import { Hold, HoldStatus } from '@Contexts/Booking/Domain/Hold/Hold';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';

const range = (from: string, to: string): NightRange => {
  const made = NightRange.from({ from, to });
  if (made.isFailure()) throw made.error;
  return made.data;
};

const at = (time: string) => new Date(`2030-05-01T${time}Z`);

const placed = () =>
  Hold.place({
    listingId: 'listing-1',
    travellerId: 'traveller-1',
    stay: range('2030-06-01', '2030-06-03'),
    guests: 2,
    at: at('10:00:00'),
    ttlSeconds: 900,
  });

describe('Hold', () => {
  it('is placed running until its time, and records that its nights are held', () => {
    const hold = placed();

    expect(hold.running(at('10:14:59'))).toBe(true);
    expect(hold.running(at('10:15:00'))).toBe(false);
    expect(hold.pullDomainEvents().map(event => event.payload)).toEqual([
      expect.objectContaining({
        holdId: hold.id.value,
        travellerId: 'traveller-1',
        checkIn: '2030-06-01',
        checkOut: '2030-06-03',
        guests: 2,
        expiresAt: '2030-05-01T10:15:00.000Z',
      }),
    ]);
  });

  it('is released while it runs, and refused once its time has passed', () => {
    const hold = placed();
    hold.pullDomainEvents();

    expect(hold.release(at('10:15:00')).isFailure()).toBe(true);
    expect(hold.toSnapshot().status).toBe(HoldStatus.HELD);

    expect(hold.release(at('10:01:00')).isSuccess()).toBe(true);
    expect(hold.toSnapshot().status).toBe(HoldStatus.RELEASED);
    expect(hold.pullDomainEvents().map(event => event.payload)).toEqual([
      expect.objectContaining({ holdId: hold.id.value }),
    ]);
    expect(hold.release(at('10:02:00')).isFailure()).toBe(true);
  });

  it('is used up by a booking while it runs, and names the booking', () => {
    const hold = placed();
    hold.pullDomainEvents();

    expect(hold.use('booking-1', at('10:01:00')).isSuccess()).toBe(true);
    expect(hold.toSnapshot().status).toBe(HoldStatus.USED);
    expect(hold.pullDomainEvents().map(event => event.payload)).toEqual([
      expect.objectContaining({ holdId: hold.id.value, bookingId: 'booking-1' }),
    ]);
    expect(hold.use('booking-2', at('10:02:00')).isFailure()).toBe(true);
  });

  it('is rebuilt from storage without recording anything', () => {
    const hold = placed();
    const snapshot = { ...hold.toSnapshot(), version: 3 };

    const rebuilt = Hold.fromSnapshot(snapshot);

    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });
});
