import { Id } from '@Architecture/Domain';

import { ListingCalendar } from './ListingCalendar';
import { NightRange } from './NightRange';

const AT = new Date('2027-03-01T10:00:00.000Z');
const HOST = new Id('host-1');
const host = { id: HOST, managesOrganisation: false };
const typeOf = (error: unknown) => (error as { type?: string }).type;

function calendar(): ListingCalendar {
  return ListingCalendar.create({ listingId: 'listing-1', hostId: HOST });
}

function rebuilt(each: ListingCalendar): ListingCalendar {
  return ListingCalendar.fromSnapshot(each.toSnapshot());
}

describe('ListingCalendar and the channel manager (the hotel-distribution storm)', () => {
  it('keeps the nights the channel manager closes apart from the host’s blocks, and only it opens them', () => {
    const each = calendar();
    each.closeByChannel(['2027-03-02', '2027-03-03', '2027-02-27'], AT);
    expect(each.pullDomainEvents().map(event => [event.name, event.payload])).toEqual([
      ['NightsClosedByChannelEvent', { listingId: 'listing-1', nights: ['2027-03-02', '2027-03-03'] }],
    ]);
    expect(each.givesEveryNight(['2027-03-02'], AT)).toBe(false);
    expect(each.availability(['2027-03-02', '2027-03-04'], AT)).toEqual([
      { date: '2027-03-02', available: false, source: 'channel' },
      { date: '2027-03-04', available: true, source: null },
    ]);

    // The host frees what the host blocked, never what the channel manager closed.
    each.unblock(host, NightRange.create({ from: '2027-03-02', to: '2027-03-04' }).data as NightRange);
    expect(each.givesEveryNight(['2027-03-02'], AT)).toBe(false);

    const again = rebuilt(each);
    again.block(host, NightRange.create({ from: '2027-03-03', to: '2027-03-04' }).data as NightRange, AT);
    again.closeByChannel(['2027-03-02'], AT);
    again.pullDomainEvents();
    again.openByChannel(['2027-03-02', '2027-03-03', '2027-03-09'], AT);
    expect(again.pullDomainEvents().map(event => event.payload)).toEqual([
      { listingId: 'listing-1', nights: ['2027-03-02', '2027-03-03'] },
    ]);
    expect(again.givesEveryNight(['2027-03-02'], AT)).toBe(true);
    // The host's own block stays.
    expect(again.givesEveryNight(['2027-03-03'], AT)).toBe(false);
    again.openByChannel(['2027-03-02'], AT);
    expect(again.pullDomainEvents()).toEqual([]);
  });

  it('refuses a stay shorter than its arrival night asks, by name, beside the nights being free', () => {
    const each = calendar();
    expect(each.restrict(host, [{ date: '2027-03-02', minNightsFromArrival: 3 }], AT).isSuccess()).toBe(true);
    expect(each.pullDomainEvents().map(event => event.payload)).toEqual([
      {
        listingId: 'listing-1',
        nights: [{ date: '2027-03-02', minNightsFromArrival: 3, closedToArrival: false, closedToDeparture: false }],
      },
    ]);

    const short = each.take(new Id('b-1'), ['2027-03-02', '2027-03-03'], { at: AT });
    expect(typeOf(short.error)).toBe('StayTooShortFromArrival');
    // A stay arriving another night is not held to it.
    expect(each.take(new Id('b-2'), ['2027-03-03'], { at: AT }).isSuccess()).toBe(true);
    expect(each.take(new Id('b-3'), ['2027-03-04', '2027-03-05', '2027-03-06'], { at: AT }).isSuccess()).toBe(true);
  });

  it('refuses a stay arriving on a night closed to arrival, or leaving on a day closed to departure', () => {
    const each = rebuilt(calendar());
    each.restrict(
      host,
      [
        { date: '2027-03-02', closedToArrival: true },
        { date: '2027-03-05', closedToDeparture: true },
      ],
      AT,
    );
    const restored = rebuilt(each);
    expect(typeOf(restored.take(new Id('b-1'), ['2027-03-02'], { at: AT }).error)).toBe('ClosedToArrival');
    expect(typeOf(restored.take(new Id('b-1'), ['2027-03-03', '2027-03-04'], { at: AT }).error)).toBe(
      'ClosedToDeparture',
    );
    expect(restored.take(new Id('b-1'), ['2027-03-03', '2027-03-04', '2027-03-05'], { at: AT }).isSuccess()).toBe(true);
  });

  it('refuses to keep a request that no longer meets the restrictions when its host accepts it', () => {
    const each = calendar();
    each.take(new Id('b-1'), ['2027-03-02'], { at: AT, heldUntil: new Date('2027-03-02T10:00:00.000Z') });
    each.restrict(host, [{ date: '2027-03-02', minNightsFromArrival: 2 }], AT);
    expect(typeOf(each.keep(new Id('b-1'), AT).error)).toBe('StayTooShortFromArrival');
  });

  it('keeps what a change leaves out, drops a night that restricts nothing, and is set by the host only', () => {
    const each = calendar();
    each.restrict(host, [{ date: '2027-03-02', minNightsFromArrival: 2, closedToArrival: true }], AT);
    each.restrict(host, [{ date: '2027-03-02', closedToDeparture: true }], AT);
    expect(each.restrictionOf('2027-03-02')).toEqual({
      minNightsFromArrival: 2,
      closedToArrival: true,
      closedToDeparture: true,
    });
    each.pullDomainEvents();

    each.restrict(host, [{ date: '2027-03-02', closedToDeparture: true }], AT);
    expect(each.pullDomainEvents()).toEqual([]);

    each.restrict(
      host,
      [{ date: '2027-03-02', minNightsFromArrival: null, closedToArrival: false, closedToDeparture: false }],
      AT,
    );
    expect(each.restrictionOf('2027-03-02')).toBeUndefined();
    expect(each.toSnapshot().restrictions).toEqual([]);

    expect(typeOf(each.restrict(host, [{ date: '2027-03-02', minNightsFromArrival: 0 }], AT).error)).toBe(
      'InvalidNightRestriction',
    );
    expect(typeOf(each.restrict(host, [{ date: '2027-03-02', minNightsFromArrival: 2.5 }], AT).error)).toBe(
      'InvalidNightRestriction',
    );
    const stranger = { id: new Id('someone'), managesOrganisation: false };
    expect(typeOf(each.restrict(stranger, [{ date: '2027-03-02', closedToArrival: true }], AT).error)).toBe(
      'NotTheListingHost',
    );
  });
});
