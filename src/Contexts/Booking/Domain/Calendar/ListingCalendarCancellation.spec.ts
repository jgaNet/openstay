import { Id } from '@Architecture/Domain';

import { ListingCalendar } from './ListingCalendar';
import { NightRange } from './NightRange';

const host = new Id('host-1');
const range = NightRange.create({ from: '2027-03-02', to: '2027-03-05' }).data as NightRange;
const nights = range.nights();
const at = new Date('2027-03-01T10:00:00Z');
const calendar = () => ListingCalendar.create({ listingId: 'listing-1', hostId: host });

describe('A cancelled booking frees every night it took', () => {
  it('frees the kept nights of a cancelled booking, which a release for a decision never does', () => {
    const c = calendar();
    c.take(new Id('booking-1'), nights, { at });
    c.pullDomainEvents();

    expect(c.release(new Id('booking-1'))).toBe(false);
    expect(c.givesEveryNight(nights, at)).toBe(false);

    expect(c.release(new Id('booking-1'), { kept: true })).toBe(true);
    expect(c.givesEveryNight(nights, at)).toBe(true);
    expect(c.pullDomainEvents().map(event => event.constructor.name)).toEqual(['NightsReleasedEvent']);
  });

  it('frees a request’s held nights too, and records nothing once they are free', () => {
    const c = calendar();
    c.take(new Id('booking-1'), nights, { heldUntil: new Date('2027-03-02T10:00:00Z'), at });
    expect(c.release(new Id('booking-1'), { kept: true })).toBe(true);
    expect(c.release(new Id('booking-1'), { kept: true })).toBe(false);
  });

  it('frees only the nights of the cancelled booking', () => {
    const c = calendar();
    const first = NightRange.create({ from: '2027-03-02', to: '2027-03-03' }).data as NightRange;
    const second = NightRange.create({ from: '2027-03-03', to: '2027-03-05' }).data as NightRange;
    c.take(new Id('booking-1'), first.nights(), { at });
    c.take(new Id('booking-2'), second.nights(), { at });

    c.release(new Id('booking-1'), { kept: true });
    expect(c.givesEveryNight(first.nights(), at)).toBe(true);
    expect(c.givesEveryNight(second.nights(), at)).toBe(false);
  });
});
