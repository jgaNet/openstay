import { Id } from '@Architecture/Domain';

import { ListingCalendar } from './ListingCalendar';
import { NightRange } from './NightRange';

const host = new Id('host-1');
const at = new Date('2027-01-01T00:00:00Z');
const later = new Date('2027-06-01T00:00:00Z');

const range = (from: string, to: string) => NightRange.create({ from, to }).data as NightRange;

function calendar(): ListingCalendar {
  return ListingCalendar.create({ listingId: 'listing-1', hostId: host });
}

/** The nights of a stay, from its first night up to the night before its last, as the calendar takes them. */
const nightsOf = (from: string, to: string) => range(from, to).nights();

describe('ListingCalendar: a city caps the nights booked in a year (feature 93)', () => {
  it('confirms a stay that keeps the year within the cap', () => {
    const cal = calendar();
    const taken = cal.take(new Id('b1'), nightsOf('2027-03-01', '2027-03-04'), { at, nightCap: 3 });

    expect(taken.isSuccess()).toBe(true);
    expect(cal.confirmedNightsIn('2027')).toBe(3);
  });

  it('refuses a confirmed stay that passes the cap, and takes none of its nights', () => {
    const cal = calendar();
    cal.take(new Id('b1'), nightsOf('2027-03-01', '2027-03-09'), { at, nightCap: 10 });

    const refused = cal.take(new Id('b2'), nightsOf('2027-05-01', '2027-05-04'), { at, nightCap: 10 });

    expect(refused.isFailure()).toBe(true);
    expect(refused.error?.type).toBe('NightCapReached');
    expect(cal.confirmedNightsIn('2027')).toBe(8);
  });

  it('confirms a stay of 2 nights where 3 would pass a cap of 10 with 8 nights confirmed', () => {
    const cal = calendar();
    cal.take(new Id('b1'), nightsOf('2027-03-01', '2027-03-09'), { at, nightCap: 10 });

    expect(cal.take(new Id('b2'), nightsOf('2027-05-01', '2027-05-03'), { at, nightCap: 10 }).isSuccess()).toBe(true);
    expect(cal.take(new Id('b3'), nightsOf('2027-06-01', '2027-06-04'), { at, nightCap: 10 }).isFailure()).toBe(true);
  });

  it('counts each night in the year of its date, so a stay across the new year counts against both', () => {
    const cal = calendar();
    cal.take(new Id('b1'), nightsOf('2027-12-29', '2028-01-02'), { at, nightCap: 10 });

    expect(cal.confirmedNightsIn('2027')).toBe(3);
    expect(cal.confirmedNightsIn('2028')).toBe(1);
    expect(cal.take(new Id('b2'), nightsOf('2028-02-01', '2028-02-10'), { at, nightCap: 10 }).isSuccess()).toBe(true);
  });

  it('does not refuse a request, whose nights are held, and counts none of them until it is accepted', () => {
    const cal = calendar();
    cal.take(new Id('b1'), nightsOf('2027-03-01', '2027-03-09'), { at, nightCap: 10 });

    const requested = cal.take(new Id('r1'), nightsOf('2027-05-01', '2027-05-05'), {
      heldUntil: later,
      at,
      nightCap: 10,
    });
    expect(requested.isSuccess()).toBe(true);
    expect(cal.confirmedNightsIn('2027')).toBe(8);
  });

  it('refuses the acceptance of a request that would pass the cap, and keeps the request held', () => {
    const cal = calendar();
    cal.take(new Id('b1'), nightsOf('2027-03-01', '2027-03-09'), { at, nightCap: 10 });
    cal.take(new Id('r1'), nightsOf('2027-05-01', '2027-05-04'), { heldUntil: later, at, nightCap: 10 });

    const accepted = cal.keep(new Id('r1'), at, 10);

    expect(accepted.isFailure()).toBe(true);
    expect(accepted.error?.type).toBe('NightCapReached');
    expect(cal.confirmedNightsIn('2027')).toBe(8);
  });

  it('accepts a request that stays within the cap', () => {
    const cal = calendar();
    cal.take(new Id('b1'), nightsOf('2027-03-01', '2027-03-09'), { at, nightCap: 10 });
    cal.take(new Id('r1'), nightsOf('2027-05-01', '2027-05-03'), { heldUntil: later, at, nightCap: 10 });

    expect(cal.keep(new Id('r1'), at, 10).isSuccess()).toBe(true);
    expect(cal.confirmedNightsIn('2027')).toBe(10);
  });

  it('lets a change of dates keep its own old nights out of the count, so a shorter stay is never refused', () => {
    const cal = calendar();
    cal.take(new Id('b1'), nightsOf('2027-03-01', '2027-03-09'), { at, nightCap: 10 });
    cal.take(new Id('b2'), nightsOf('2027-05-01', '2027-05-03'), { at, nightCap: 10 });

    // The change releases b1's own nights, then takes its new ones: 8 nights of b1 leave the count first.
    cal.release(new Id('b1'), { kept: true });
    expect(cal.take(new Id('b1'), nightsOf('2027-07-01', '2027-07-09'), { at, nightCap: 10 }).isSuccess()).toBe(true);
    expect(cal.confirmedNightsIn('2027')).toBe(10);
  });

  it('refuses a change of dates that passes the cap, once its own old nights are freed', () => {
    const cal = calendar();
    cal.take(new Id('b1'), nightsOf('2027-03-01', '2027-03-04'), { at, nightCap: 10 });
    expect(cal.take(new Id('b2'), nightsOf('2027-05-01', '2027-05-08'), { at, nightCap: 10 }).isSuccess()).toBe(true);
    expect(cal.confirmedNightsIn('2027')).toBe(10);

    // b1 moves to 4 nights: 3 of its own leave the count, so 7 + 4 passes the cap of 10 by one.
    cal.release(new Id('b1'), { kept: true });
    const changed = cal.take(new Id('b1'), nightsOf('2027-07-01', '2027-07-05'), { at, nightCap: 10 });

    expect(changed.isFailure()).toBe(true);
    expect(changed.error?.type).toBe('NightCapReached');
    expect(cal.confirmedNightsIn('2027')).toBe(7);
  });

  it('confirms nothing against a cap that is lifted, and every stay within the cap is never refused', () => {
    const cal = calendar();
    cal.take(new Id('b1'), nightsOf('2027-03-01', '2027-03-09'), { at, nightCap: null });

    expect(cal.take(new Id('b2'), nightsOf('2027-05-01', '2027-05-09'), { at, nightCap: null }).isSuccess()).toBe(true);
    expect(cal.confirmedNightsIn('2027')).toBe(16);
  });

  it('keeps the confirmed nights a cap set later has already passed: the cap only refuses what comes after', () => {
    const cal = calendar();
    cal.take(new Id('b1'), nightsOf('2027-03-01', '2027-03-09'), { at, nightCap: null });

    expect(cal.confirmedNightsIn('2027')).toBe(8);
    expect(cal.take(new Id('b2'), nightsOf('2027-05-01', '2027-05-02'), { at, nightCap: 4 }).isFailure()).toBe(true);
  });
});
