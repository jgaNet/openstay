import { Id } from '@Architecture/Domain';

import { EmptyRange, NotTheListingHost, RangeTooLong } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import { NightsBlockedEvent, NightsUnblockedEvent } from '@Contexts/Booking/Domain/Calendar/Events/CalendarEvents';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { InvalidDate } from '@Contexts/Booking/Domain/Search/SearchExceptions';

describe('ListingCalendar', () => {
  const host = Id.generate();
  const stranger = Id.generate();

  it('blocks the nights from a day to the night before another, recording the ones it newly blocked', () => {
    const calendar = ListingCalendar.open('listing');
    expect(calendar.pullDomainEvents()).toEqual([]);
    expect(calendar.block({ from: '2026-12-30', to: '2027-01-02' }, host, host).isSuccess()).toBe(true);
    expect(calendar.blocked).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);

    calendar.pullDomainEvents();
    calendar.block({ from: '2027-01-01', to: '2027-01-03' }, host, host);
    const [fact] = calendar.pullDomainEvents();
    expect(fact).toBeInstanceOf(NightsBlockedEvent);
    expect(fact.payload).toEqual({
      listingId: 'listing',
      from: '2027-01-01',
      to: '2027-01-03',
      nights: ['2027-01-02'],
    });
  });

  it('accepts blocking blocked nights and freeing free ones, and changes nothing', () => {
    const calendar = ListingCalendar.open('listing');
    calendar.block({ from: '2026-05-01', to: '2026-05-03' }, host, host);
    calendar.pullDomainEvents();
    expect(calendar.block({ from: '2026-05-01', to: '2026-05-02' }, host, host).isSuccess()).toBe(true);
    expect(calendar.unblock({ from: '2026-06-01', to: '2026-06-02' }, host, host).isSuccess()).toBe(true);
    expect(calendar.pullDomainEvents()).toEqual([]);
    expect(calendar.blocked).toEqual(['2026-05-01', '2026-05-02']);
  });

  it('frees blocked nights, recording the ones that were blocked', () => {
    const calendar = ListingCalendar.open('listing');
    calendar.block({ from: '2026-05-01', to: '2026-05-03' }, host, host);
    calendar.pullDomainEvents();
    calendar.unblock({ from: '2026-04-30', to: '2026-05-02' }, host, host);
    expect(calendar.blocked).toEqual(['2026-05-02']);
    const [fact] = calendar.pullDomainEvents();
    expect(fact).toBeInstanceOf(NightsUnblockedEvent);
    expect(fact.payload).toMatchObject({ nights: ['2026-05-01'] });
  });

  it.each([
    ['2026-02-30', '2026-03-02', InvalidDate],
    ['2026-05-01', 'soon', InvalidDate],
    ['2026-05-01', '2026-05-01', EmptyRange],
    ['2026-05-02', '2026-05-01', EmptyRange],
    ['2026-01-01', '2027-01-02', RangeTooLong],
  ])('refuses the range %s to %s', (from, to, rule) => {
    const calendar = ListingCalendar.open('listing');
    expect(calendar.block({ from, to }, host, host).error).toBeInstanceOf(rule);
    expect(calendar.unblock({ from, to }, host, host).error).toBeInstanceOf(rule);
  });

  it('takes 365 nights at most, and lets only the listing host block or free', () => {
    const calendar = ListingCalendar.open('listing');
    expect(calendar.block({ from: '2026-01-01', to: '2027-01-01' }, host, host).isSuccess()).toBe(true);
    expect(calendar.blocked).toHaveLength(365);
    expect(calendar.block({ from: '2026-01-01', to: '2026-01-02' }, stranger, host).error).toBeInstanceOf(
      NotTheListingHost,
    );
    expect(calendar.unblock({ from: '2026-01-01', to: '2026-01-02' }, stranger, host).error).toBeInstanceOf(
      NotTheListingHost,
    );
  });

  it('round-trips through its snapshot, recording nothing, and throws on a corrupted one', () => {
    const calendar = ListingCalendar.open('listing');
    calendar.block({ from: '2026-05-01', to: '2026-05-03' }, host, host);
    const rebuilt = ListingCalendar.fromSnapshot({ ...calendar.toSnapshot(), version: 3 });
    expect(rebuilt.toSnapshot()).toEqual({ ...calendar.toSnapshot(), version: 3 });
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(() => ListingCalendar.fromSnapshot({ ...calendar.toSnapshot(), blocked: ['May 1st'] })).toThrow();
  });
});
