import { Id } from '@Architecture/Domain';

import { ListingCalendar } from './ListingCalendar';
import { NightRange } from './NightRange';
import { OutsideCalendarUrls } from './OutsideCalendar';

const host = { id: new Id('host-1'), managesOrganisation: false };
const at = new Date('2027-03-01T12:00:00Z');
const A = 'https://a.test/a.ics';
const B = 'https://b.test/b.ics';

const ics = (...events: [string, string, string?][]) =>
  [
    'BEGIN:VCALENDAR',
    ...events.flatMap(([uid, start, end]) => [
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTART;VALUE=DATE:${start}`,
      ...(end ? [`DTEND;VALUE=DATE:${end}`] : []),
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ].join('\r\n');

function linked(...urls: string[]): ListingCalendar {
  const calendar = ListingCalendar.create({ listingId: 'listing-1', hostId: host.id });
  calendar.linkOutsideCalendars(host, OutsideCalendarUrls.create(urls).data as OutsideCalendarUrls, at);
  calendar.pullDomainEvents();
  return calendar;
}

const sources = (calendar: ListingCalendar, ...nights: string[]) =>
  calendar.availability(nights, at).map(night => `${night.date}:${night.available}:${night.source}`);

describe('A calendar that follows outside calendars', () => {
  it('blocks the nights of each event from today on, and records it', () => {
    const calendar = linked(A);
    calendar.syncOutsideCalendar(A, ics(['x', '20270227', '20270303'], ['y', '20270310']), at);

    expect(sources(calendar, '2027-03-01', '2027-03-02', '2027-03-03', '2027-03-10', '2027-03-11')).toEqual([
      '2027-03-01:false:import',
      '2027-03-02:false:import',
      '2027-03-03:true:null',
      '2027-03-10:false:import',
      '2027-03-11:true:null',
    ]);
    expect(calendar.toSnapshot().outsideCalendars?.[0].nights).toEqual(['2027-03-01', '2027-03-02', '2027-03-10']);
    expect(calendar.givesEveryNight(['2027-03-10'], at)).toBe(false);
    const events = calendar.pullDomainEvents();
    expect(events.map(event => event.constructor.name)).toEqual(['ImportedNightsBlockedEvent']);
    expect(calendar.importedCalendars()).toEqual([
      { url: A, lastAttemptAt: at.toISOString(), lastSyncAt: at.toISOString(), reason: null },
    ]);
  });

  it('takes nothing from a booking or a hold', () => {
    const calendar = linked(A);
    calendar.take(new Id('booking-1'), ['2027-03-05'], { at, heldUntil: new Date('2027-03-02T00:00:00Z') });
    calendar.syncOutsideCalendar(A, ics(['x', '20270304', '20270307']), at);
    expect(calendar.toSnapshot().outsideCalendars?.[0].nights).toEqual(['2027-03-04', '2027-03-06']);
  });

  it('follows the events as they now are: moved nights move, and a night another calendar blocks stays blocked', () => {
    const calendar = linked(A, B);
    calendar.syncOutsideCalendar(A, ics(['x', '20270305', '20270307']), at);
    calendar.syncOutsideCalendar(B, ics(['z', '20270306', '20270308']), at);
    calendar.pullDomainEvents();

    calendar.syncOutsideCalendar(A, ics(['x', '20270310', '20270311']), at);
    expect(sources(calendar, '2027-03-05', '2027-03-06', '2027-03-07', '2027-03-10')).toEqual([
      '2027-03-05:true:null',
      '2027-03-06:false:import',
      '2027-03-07:false:import',
      '2027-03-10:false:import',
    ]);
    const events = calendar.pullDomainEvents();
    expect(events.map(event => [event.constructor.name, event.payload])).toEqual([
      ['ImportedNightsBlockedEvent', { listingId: 'listing-1', from: '2027-03-10', to: '2027-03-10', nights: 1 }],
      ['ImportedNightsReleasedEvent', { listingId: 'listing-1', from: '2027-03-05', to: '2027-03-05', nights: 1 }],
    ]);
  });

  it('changes nothing but the time of the fetch and its reason when it failed or read no calendar', () => {
    const calendar = linked(A);
    calendar.syncOutsideCalendar(A, ics(['x', '20270305']), at);
    calendar.pullDomainEvents();
    // Within six hours of the last read: the link has not stopped answering yet (the calendar-sync-health storm).
    const later = new Date('2027-03-01T15:00:00Z');

    calendar.syncOutsideCalendar(A, null, later);
    calendar.syncOutsideCalendar(A, 'Not found', later);
    expect(calendar.toSnapshot().outsideCalendars?.[0].nights).toEqual(['2027-03-05']);
    expect(calendar.importedCalendars()).toEqual([
      { url: A, lastAttemptAt: later.toISOString(), lastSyncAt: at.toISOString(), reason: 'notACalendar' },
    ]);
    expect(calendar.pullDomainEvents()).toEqual([]);
  });

  it('frees at once the nights only an unlinked calendar blocked', () => {
    const calendar = linked(A, B);
    calendar.syncOutsideCalendar(A, ics(['x', '20270305', '20270307']), at);
    calendar.syncOutsideCalendar(B, ics(['z', '20270306']), at);
    calendar.pullDomainEvents();

    calendar.linkOutsideCalendars(host, OutsideCalendarUrls.create([B]).data as OutsideCalendarUrls, at);
    expect(sources(calendar, '2027-03-05', '2027-03-06')).toEqual(['2027-03-05:true:null', '2027-03-06:false:import']);
    expect(calendar.pullDomainEvents().map(event => event.constructor.name)).toEqual([
      'OutsideCalendarsLinkedEvent',
      'ImportedNightsReleasedEvent',
    ]);
  });

  it("keeps the host's blocks apart: an event never frees them, and the host's unblock frees only them", () => {
    const calendar = linked(A);
    calendar.block(host, NightRange.create({ from: '2027-03-05', to: '2027-03-07' }).data as NightRange, at);
    calendar.syncOutsideCalendar(A, ics(['x', '20270306', '20270308']), at);
    calendar.syncOutsideCalendar(A, ics(), at);
    expect(sources(calendar, '2027-03-05', '2027-03-06', '2027-03-07')).toEqual([
      '2027-03-05:false:null',
      '2027-03-06:false:null',
      '2027-03-07:true:null',
    ]);

    calendar.syncOutsideCalendar(A, ics(['x', '20270306', '20270308']), at);
    calendar.unblock(host, NightRange.create({ from: '2027-03-05', to: '2027-03-08' }).data as NightRange);
    expect(sources(calendar, '2027-03-05', '2027-03-06', '2027-03-07')).toEqual([
      '2027-03-05:true:null',
      '2027-03-06:false:import',
      '2027-03-07:false:import',
    ]);
    expect(calendar.toSnapshot().blockedNights).toEqual([]);
  });

  it('is linked only by the host or a manager', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1', hostId: host.id });
    const urls = OutsideCalendarUrls.create([A]).data as OutsideCalendarUrls;
    const refused = calendar.linkOutsideCalendars({ id: new Id('someone'), managesOrganisation: false }, urls, at);
    expect(refused.isFailure() && refused.error.type).toBe('NotTheListingHost');
    expect(
      calendar.linkOutsideCalendars({ id: new Id('manager'), managesOrganisation: true }, urls, at).isSuccess(),
    ).toBe(true);
  });

  it('records nothing when a second sweep reads the same answer, as a second server does', () => {
    const calendar = linked(A);
    calendar.syncOutsideCalendar(A, ics(['x', '20270305', '20270307']), at);
    calendar.pullDomainEvents();
    const before = calendar.toSnapshot().outsideCalendars?.[0].nights;
    calendar.syncOutsideCalendar(A, ics(['x', '20270305', '20270307']), at);
    expect(calendar.pullDomainEvents()).toEqual([]);
    expect(calendar.toSnapshot().outsideCalendars?.[0].nights).toEqual(before);
  });

  it('comes back from its snapshot as it was', () => {
    const calendar = linked(A);
    calendar.syncOutsideCalendar(A, ics(['x', '20270305']), at);
    const again = ListingCalendar.fromSnapshot(calendar.toSnapshot());
    expect(again.toSnapshot()).toEqual(calendar.toSnapshot());
    expect(again.pullDomainEvents()).toEqual([]);
  });
});
