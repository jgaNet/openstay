import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';

const HOST = 'host-1';
const range = (from: string, to: string) => NightRange.create({ from, to }).data as NightRange;

describe('ListingCalendar', () => {
  it('starts with every night free, and generates its own identity', () => {
    const calendar = ListingCalendar.create({ listingId: 'loft' });
    expect(calendar.blockedNights).toEqual([]);
    expect(calendar.version).toBe(0);
    expect(calendar.toSnapshot().id).toBeTruthy();
  });

  it('blocks the nights of a range, and records what it blocked', () => {
    const calendar = ListingCalendar.create({ listingId: 'loft' });
    const result = calendar.block({ actorId: HOST, hostId: HOST, range: range('2026-07-01', '2026-07-03') });

    expect(result.isSuccess()).toBe(true);
    expect(calendar.blockedNights).toEqual(['2026-07-01', '2026-07-02']);
    expect(calendar.pullDomainEvents()).toEqual([
      expect.objectContaining({
        name: 'NightsBlockedEvent',
        payload: { listingId: 'loft', from: '2026-07-01', to: '2026-07-03' },
      }),
    ]);
  });

  it('records nothing when every night of a block was blocked already, and when freeing nights that are free', () => {
    const calendar = ListingCalendar.create({ listingId: 'loft' });
    calendar.block({ actorId: HOST, hostId: HOST, range: range('2026-07-01', '2026-07-02') });
    calendar.pullDomainEvents();

    expect(calendar.block({ actorId: HOST, hostId: HOST, range: range('2026-07-01', '2026-07-02') }).isSuccess()).toBe(
      true,
    );
    expect(
      calendar.unblock({ actorId: HOST, hostId: HOST, range: range('2026-07-10', '2026-07-12') }).isSuccess(),
    ).toBe(true);
    expect(calendar.pullDomainEvents()).toEqual([]);
  });

  it('frees blocked nights and records it', () => {
    const calendar = ListingCalendar.create({ listingId: 'loft' });
    calendar.block({ actorId: HOST, hostId: HOST, range: range('2026-07-01', '2026-07-04') });
    calendar.pullDomainEvents();

    calendar.unblock({ actorId: HOST, hostId: HOST, range: range('2026-07-02', '2026-07-03') });
    expect(calendar.blockedNights).toEqual(['2026-07-01', '2026-07-03']);
    expect(calendar.pullDomainEvents().map(event => event.name)).toEqual(['NightsUnblockedEvent']);
  });

  it('refuses a block or a free by anyone but the host, and changes nothing', () => {
    const calendar = ListingCalendar.create({ listingId: 'loft' });

    const blocked = calendar.block({ actorId: 'someone', hostId: HOST, range: range('2026-07-01', '2026-07-02') });
    expect(blocked.error?.type).toBe('NotTheHostOfListing');
    expect(calendar.blockedNights).toEqual([]);
    expect(calendar.pullDomainEvents()).toEqual([]);
  });

  it('is rebuilt from storage with the nights it held, recording nothing', () => {
    const calendar = ListingCalendar.fromSnapshot({
      id: 'c1',
      listingId: 'loft',
      blockedNights: ['2026-07-05'],
      takenNights: [],
      version: 3,
    });
    expect(calendar.blockedNights).toEqual(['2026-07-05']);
    expect(calendar.version).toBe(3);
    expect(calendar.pullDomainEvents()).toEqual([]);
  });

  it('takes the nights of a stay for a booking, and records it with the booking that holds them', () => {
    const calendar = ListingCalendar.create({ listingId: 'loft' });
    const taken = calendar.takeNights({ bookingId: 'b1', range: range('2026-07-01', '2026-07-03'), holdUntil: null });
    expect(taken.isSuccess()).toBe(true);
    expect(calendar.takenNights).toEqual([
      { night: '2026-07-01', bookingId: 'b1', holdUntil: null },
      { night: '2026-07-02', bookingId: 'b1', holdUntil: null },
    ]);
    expect(calendar.pullDomainEvents()).toEqual([
      expect.objectContaining({ name: 'NightsTakenEvent', payload: expect.objectContaining({ bookingId: 'b1' }) }),
    ]);
  });

  it('refuses a stay that touches a night already held or blocked, and takes none of its nights', () => {
    const calendar = ListingCalendar.create({ listingId: 'loft' });
    calendar.takeNights({ bookingId: 'b1', range: range('2026-07-01', '2026-07-03'), holdUntil: null });
    calendar.block({ actorId: HOST, hostId: HOST, range: range('2026-07-05', '2026-07-06') });

    const overlapping = calendar.takeNights({
      bookingId: 'b2',
      range: range('2026-07-02', '2026-07-04'),
      holdUntil: null,
    });
    expect(overlapping.error?.type).toBe('NightsTaken');
    const blocked = calendar.takeNights({ bookingId: 'b2', range: range('2026-07-04', '2026-07-06'), holdUntil: null });
    expect(blocked.error?.type).toBe('NightsTaken');

    expect(calendar.takenNights.map(night => night.night)).toEqual(['2026-07-01', '2026-07-02']);
    expect(calendar.blockedNights).toEqual(['2026-07-05']);
  });

  it('refuses the host a block over a night a booking holds, and freeing blocked nights leaves taken ones held', () => {
    const calendar = ListingCalendar.create({ listingId: 'loft' });
    calendar.takeNights({ bookingId: 'b1', range: range('2026-07-01', '2026-07-02'), holdUntil: null });

    const blocked = calendar.block({ actorId: HOST, hostId: HOST, range: range('2026-07-01', '2026-07-03') });
    expect(blocked.error?.type).toBe('NightsTaken');
    expect(calendar.blockedNights).toEqual([]);

    calendar.unblock({ actorId: HOST, hostId: HOST, range: range('2026-07-01', '2026-07-02') });
    expect(calendar.takenNights).toEqual([{ night: '2026-07-01', bookingId: 'b1', holdUntil: null }]);
  });

  it('is rebuilt from storage with the nights a booking took, recording nothing', () => {
    const calendar = ListingCalendar.fromSnapshot({
      id: 'c1',
      listingId: 'loft',
      blockedNights: [],
      takenNights: [{ night: '2026-07-01', bookingId: 'b1', holdUntil: null }],
      version: 2,
    });
    expect(calendar.takenNights).toEqual([{ night: '2026-07-01', bookingId: 'b1', holdUntil: null }]);
    expect(calendar.pullDomainEvents()).toEqual([]);
  });

  it('holds a request its nights until its hold ends, then they are free and another booking takes them', () => {
    const calendar = ListingCalendar.create({ listingId: 'loft' });
    const holdUntil = '2026-06-02T10:00:00.000Z';
    calendar.takeNights({
      bookingId: 'request',
      range: range('2026-07-01', '2026-07-03'),
      holdUntil,
      at: '2026-06-01T09:00:00.000Z',
    });

    const during = calendar.takeNights({
      bookingId: 'b2',
      range: range('2026-07-02', '2026-07-03'),
      holdUntil: null,
      at: '2026-06-02T09:59:00.000Z',
    });
    expect(during.error?.type).toBe('NightsTaken');
    const blocked = calendar.block({
      actorId: HOST,
      hostId: HOST,
      range: range('2026-07-01', '2026-07-02'),
      at: '2026-06-02T09:59:00.000Z',
    });
    expect(blocked.error?.type).toBe('NightsTaken');

    const after = calendar.takeNights({
      bookingId: 'b2',
      range: range('2026-07-01', '2026-07-03'),
      holdUntil: null,
      at: holdUntil,
    });
    expect(after.isSuccess()).toBe(true);
    expect(calendar.takenNights.map(night => night.bookingId)).toEqual(['b2', 'b2']);
  });

  it('keeps the nights of an accepted request for good, and releases only the nights its booking holds', () => {
    const calendar = ListingCalendar.create({ listingId: 'loft' });
    calendar.takeNights({
      bookingId: 'r1',
      range: range('2026-07-01', '2026-07-02'),
      holdUntil: '2026-06-02T00:00:00.000Z',
      at: '2026-06-01T00:00:00.000Z',
    });
    calendar.settle({ bookingId: 'r1' });
    expect(calendar.takenNights).toEqual([{ night: '2026-07-01', bookingId: 'r1', holdUntil: null }]);

    calendar.releaseNights({ bookingId: 'someone-else', range: range('2026-07-01', '2026-07-02') });
    expect(calendar.pullDomainEvents().map(event => event.name)).toEqual(['NightsTakenEvent']);

    calendar.releaseNights({ bookingId: 'r1', range: range('2026-07-01', '2026-07-02') });
    expect(calendar.takenNights).toEqual([]);
    expect(calendar.pullDomainEvents().map(event => event.name)).toEqual(['NightsReleasedEvent']);
  });

  it('takes the nights of a hold like a booking, free to the traveller who holds them and to nobody else until its time', () => {
    const calendar = ListingCalendar.create({ listingId: 'loft' });
    const stay = range('2026-07-10', '2026-07-12');
    calendar.takeNights({
      bookingId: 'hold-1',
      range: stay,
      holdUntil: '2026-07-01T10:15:00.000Z',
      at: '2026-07-01T10:00:00.000Z',
    });

    const during = '2026-07-01T10:05:00.000Z';
    expect(calendar.free({ range: stay, at: during })).toBe(false);
    expect(calendar.free({ range: stay, at: during, ownHoldIds: ['hold-1'] })).toBe(true);
    expect(calendar.free({ range: stay, at: during, ownHoldIds: ['hold-2'] })).toBe(false);
    expect(calendar.takeNights({ bookingId: 'booking-2', range: stay, holdUntil: null, at: during }).error?.type).toBe(
      'NightsTaken',
    );

    const after = '2026-07-01T10:15:00.000Z';
    expect(calendar.free({ range: stay, at: after })).toBe(true);
    expect(calendar.takeNights({ bookingId: 'booking-2', range: stay, holdUntil: null, at: after }).isSuccess()).toBe(
      true,
    );
  });

  it('frees the nights a hold took when it is released, and no other nights', () => {
    const calendar = ListingCalendar.create({ listingId: 'loft' });
    const stay = range('2026-07-10', '2026-07-13');
    calendar.takeNights({
      bookingId: 'hold-1',
      range: stay,
      holdUntil: '2026-07-01T10:15:00.000Z',
      at: '2026-07-01T10:00:00.000Z',
    });
    calendar.pullDomainEvents();

    calendar.releaseNights({ bookingId: 'hold-1', range: stay });
    expect(calendar.takenNights).toEqual([]);
    expect(calendar.pullDomainEvents().map(event => event.name)).toEqual(['NightsReleasedEvent']);
  });
});
