import { Id } from '@Architecture/Domain';

import { ListingCalendar, isValidCalendarLink } from './ListingCalendar';

const host = new Id('host-1');
const hostCaller = { id: host, managesOrganisation: false };
const manager = { id: new Id('manager-1'), managesOrganisation: true };
const stranger = { id: new Id('stranger-1'), managesOrganisation: false };
const secret = 'a'.repeat(20) + 'b'.repeat(20);
const other = 'c'.repeat(20) + 'd'.repeat(20);
const calendar = () => ListingCalendar.create({ listingId: 'listing-1', hostId: host });

describe('A listing calendar has a secret address', () => {
  it('keeps the address made first, and answers it on every later read, recording nothing', () => {
    const c = calendar();
    expect(c.calendarLink).toBeNull();

    expect(c.ensureLink(hostCaller, secret).data).toBe(secret);
    expect(c.ensureLink(hostCaller, other).data).toBe(secret);
    expect(c.calendarLink).toBe(secret);
    expect(c.pullDomainEvents()).toEqual([]);
  });

  it('is kept across a snapshot', () => {
    const c = calendar();
    c.ensureLink(hostCaller, secret);
    expect(ListingCalendar.fromSnapshot(c.toSnapshot()).calendarLink).toBe(secret);
  });

  it('is given to the host and to a manager of the organisation, and refused to anyone else', () => {
    expect(calendar().ensureLink(manager, secret).isSuccess()).toBe(true);
    expect(calendar().ensureLink(stranger, secret).error?.type).toBe('NotTheListingHost');
  });

  it('is replaced at once by a rotation, which records that it was rotated and not the address', () => {
    const c = calendar();
    c.ensureLink(hostCaller, secret);
    c.pullDomainEvents();

    expect(c.rotateLink(hostCaller, other).data).toBe(other);
    expect(c.calendarLink).toBe(other);
    const events = c.pullDomainEvents();
    expect(events.map(event => event.constructor.name)).toEqual(['CalendarLinkRotatedEvent']);
    expect(JSON.stringify(events)).not.toContain(other);
  });

  it('is rotated by a manager, and refused to a stranger and to a secret that is too short or names the listing', () => {
    const c = calendar();
    expect(c.rotateLink(manager, secret).isSuccess()).toBe(true);
    expect(c.rotateLink(stranger, other).error?.type).toBe('NotTheListingHost');
    expect(c.rotateLink(hostCaller, 'short').error?.type).toBe('InvalidCalendarLink');
    expect(c.rotateLink(hostCaller, `${'x'.repeat(40)}listing-1`).error?.type).toBe('InvalidCalendarLink');
    expect(c.calendarLink).toBe(secret);
  });

  it('accepts only at least 32 letters and digits, without the listing id', () => {
    expect(isValidCalendarLink('a'.repeat(32), 'listing-1')).toBe(true);
    expect(isValidCalendarLink('a'.repeat(31), 'listing-1')).toBe(false);
    expect(isValidCalendarLink('a-'.repeat(20), 'listing-1')).toBe(false);
    expect(isValidCalendarLink(`${'a'.repeat(20)}listing-1`, 'listing-1')).toBe(false);
  });
});
