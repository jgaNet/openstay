import { Id } from '@Architecture/Domain';

import { NightRange } from './NightRange';
import { ListingCalendar } from './ListingCalendar';
import { NightsAlreadyBooked, NightsNotAvailable, NightsNotHeld } from './CalendarExceptions';

const host = new Id('host-1');
const range = NightRange.create({ from: '2027-03-02', to: '2027-03-05' }).data as NightRange;
const nights = range.nights();
const at = new Date('2027-03-01T10:00:00Z');
const hour = 60 * 60 * 1000;
const heldUntil = new Date(at.getTime() + hour);

const calendar = () => ListingCalendar.create({ listingId: 'listing-1', hostId: host });

describe('A calendar holds the nights of a request until its hold runs out', () => {
  it('takes no other booking, and no host block, on the nights of a live hold', () => {
    const c = calendar();
    expect(c.take(new Id('booking-1'), nights, { heldUntil, at }).isSuccess()).toBe(true);

    expect(c.givesEveryNight(nights, at)).toBe(false);
    expect(c.availability(nights, at).every(night => !night.available)).toBe(true);
    expect(c.take(new Id('booking-2'), nights, { at }).error).toBeInstanceOf(NightsNotAvailable);
    expect(c.block({ id: host, managesOrganisation: false }, range, at).error).toBeInstanceOf(NightsAlreadyBooked);
  });

  it('frees the nights as soon as the hold has run out, without any sweep', () => {
    const c = calendar();
    c.take(new Id('booking-1'), nights, { heldUntil, at });
    const later = new Date(heldUntil.getTime());

    expect(c.givesEveryNight(nights, later)).toBe(true);
    expect(c.take(new Id('booking-2'), nights, { at: later }).isSuccess()).toBe(true);
  });

  it('lets the host block the nights of a hold that has run out', () => {
    const c = calendar();
    c.take(new Id('booking-1'), nights, { heldUntil, at });
    expect(c.block({ id: host, managesOrganisation: false }, range, heldUntil).isSuccess()).toBe(true);
    expect(c.availability(nights, heldUntil).every(night => !night.available)).toBe(true);
  });

  it('keeps the nights for good once the request is accepted, in time', () => {
    const c = calendar();
    c.take(new Id('booking-1'), nights, { heldUntil, at });
    expect(c.keep(new Id('booking-1'), at).isSuccess()).toBe(true);
    expect(c.givesEveryNight(nights, new Date(heldUntil.getTime() + hour))).toBe(false);
  });

  it('is not kept once the hold has run out', () => {
    const c = calendar();
    c.take(new Id('booking-1'), nights, { heldUntil, at });
    expect(c.keep(new Id('booking-1'), heldUntil).error).toBeInstanceOf(NightsNotHeld);
    expect(c.keep(new Id('nobody'), at).error).toBeInstanceOf(NightsNotHeld);
  });

  it('releases the nights of a request, records that they were freed, and never frees a confirmed booking', () => {
    const c = calendar();
    c.take(new Id('booking-1'), nights, { heldUntil, at });
    c.take(new Id('booking-2'), ['2027-03-06'], { at });
    c.pullDomainEvents();

    expect(c.release(new Id('booking-1'))).toBe(true);
    expect(c.givesEveryNight(nights, at)).toBe(true);
    expect(c.release(new Id('booking-2'))).toBe(false);
    expect(c.givesEveryNight(['2027-03-06'], at)).toBe(false);
    expect(c.pullDomainEvents().map(event => event.constructor.name)).toEqual(['NightsReleasedEvent']);
  });

  it('records nothing when a release frees nothing', () => {
    const c = calendar();
    expect(c.release(new Id('nobody'))).toBe(false);
    expect(c.pullDomainEvents()).toEqual([]);
  });

  it('is stored with the hold of each night, and rebuilt with it', () => {
    const c = calendar();
    c.take(new Id('booking-1'), nights, { heldUntil, at });
    const rebuilt = ListingCalendar.fromSnapshot({ ...c.toSnapshot(), version: 1 });

    expect(rebuilt.toSnapshot().bookedNights).toEqual(
      nights.map(night => ({ night, bookingId: 'booking-1', heldUntil: heldUntil.toISOString() })),
    );
    expect(rebuilt.givesEveryNight(nights, at)).toBe(false);
    expect(rebuilt.givesEveryNight(nights, heldUntil)).toBe(true);
  });
});
