import { Id } from '@Architecture/Domain';

import { ListingCalendar } from './ListingCalendar';
import { OutsideCalendarUrls } from './OutsideCalendar';

const host = { id: new Id('host-1'), managesOrganisation: false };
const at = new Date('2027-03-01T12:00:00Z');
const A = 'https://a.test/a.ics';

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

/** The conflict announcements recorded by the calendar since the last pull: their payloads, in order. */
const announcements = (calendar: ListingCalendar) =>
  calendar
    .pullDomainEvents()
    .filter(event => event.constructor.name === 'CalendarConflictFoundEvent')
    .map(event => (event as unknown as { payload: Record<string, string> }).payload);

describe('A calendar whose imported event shares nights with a confirmed booking', () => {
  it('lists the conflict, leaves the booking its nights and blocks the event’s other nights', () => {
    const calendar = linked(A);
    calendar.take(new Id('booking-1'), ['2027-03-05', '2027-03-06'], { at });
    calendar.syncOutsideCalendar(A, ics(['x', '20270304', '20270308']), at);
    calendar.recogniseConflicts();

    expect(calendar.calendarConflicts()).toEqual([
      { bookingId: 'booking-1', url: A, uid: 'x', from: '2027-03-04', to: '2027-03-08' },
    ]);
    expect(calendar.availability(['2027-03-04', '2027-03-05', '2027-03-07'], at).map(night => night.source)).toEqual([
      'import',
      null,
      'import',
    ]);
    expect(calendar.givesEveryNight(['2027-03-05'], at)).toBe(false);
    const [announced] = announcements(calendar);
    expect(announced).toMatchObject({
      bookingId: 'booking-1',
      listingId: 'listing-1',
      hostId: 'host-1',
      url: A,
      uid: 'x',
      from: '2027-03-04',
      to: '2027-03-08',
    });
    expect(announced.id).toEqual(expect.any(String));
  });

  it('is no conflict while the booking is a request, and is one from the sweep after it is accepted', () => {
    const calendar = linked(A);
    calendar.take(new Id('request-1'), ['2027-03-05'], { at, heldUntil: new Date('2027-03-10T00:00:00Z') });
    calendar.syncOutsideCalendar(A, ics(['x', '20270304', '20270307']), at);
    calendar.recogniseConflicts();
    expect(calendar.calendarConflicts()).toEqual([]);
    expect(announcements(calendar)).toEqual([]);

    expect(calendar.keep(new Id('request-1'), at).isFailure()).toBe(false);
    expect(calendar.calendarConflicts()).toEqual([]);

    calendar.syncOutsideCalendar(A, ics(['x', '20270304', '20270307']), at);
    calendar.recogniseConflicts();
    expect(calendar.calendarConflicts().map(conflict => conflict.bookingId)).toEqual(['request-1']);
    expect(announcements(calendar)).toHaveLength(1);
  });

  it('is announced once, ever: not again when the event moves, leaves the nights and comes back, or after a restart', () => {
    const calendar = linked(A);
    calendar.take(new Id('booking-1'), ['2027-03-05'], { at });
    calendar.syncOutsideCalendar(A, ics(['x', '20270304', '20270307']), at);
    calendar.recogniseConflicts();
    const [first] = announcements(calendar);

    calendar.syncOutsideCalendar(A, ics(['x', '20270310', '20270312']), at);
    calendar.recogniseConflicts();
    expect(calendar.calendarConflicts()).toEqual([]);
    expect(announcements(calendar)).toEqual([]);

    calendar.syncOutsideCalendar(A, ics(['x', '20270304', '20270307']), at);
    calendar.recogniseConflicts();
    expect(calendar.calendarConflicts()).toHaveLength(1);
    expect(announcements(calendar)).toEqual([]);

    const restarted = ListingCalendar.fromSnapshot(calendar.toSnapshot());
    restarted.recogniseConflicts();
    expect(announcements(restarted)).toEqual([]);
    expect(restarted.toSnapshot().announcedConflicts).toEqual([
      { url: A, uid: 'x', bookingId: 'booking-1', id: first.id },
    ]);
  });

  it('ends at once when the booking is cancelled, and when the calendar is unlinked', () => {
    const calendar = linked(A);
    calendar.take(new Id('booking-1'), ['2027-03-05'], { at });
    calendar.syncOutsideCalendar(A, ics(['x', '20270304', '20270307']), at);
    calendar.recogniseConflicts();
    expect(calendar.calendarConflicts()).toHaveLength(1);

    calendar.release(new Id('booking-1'), { kept: true });
    expect(calendar.calendarConflicts()).toEqual([]);

    // The freed nights are free until the next sweep: a booking taking them now shares a night with the event, so it is a conflict.
    expect(calendar.take(new Id('booking-2'), ['2027-03-05'], { at }).isFailure()).toBe(false);
    calendar.recogniseConflicts();
    expect(calendar.calendarConflicts().map(conflict => conflict.bookingId)).toEqual(['booking-2']);

    calendar.release(new Id('booking-2'), { kept: true });

    calendar.take(new Id('booking-3'), ['2027-03-05'], { at });
    calendar.recogniseConflicts();
    expect(calendar.calendarConflicts().map(conflict => conflict.bookingId)).toEqual(['booking-3']);
    calendar.linkOutsideCalendars(host, OutsideCalendarUrls.create([]).data as OutsideCalendarUrls, at);
    expect(calendar.calendarConflicts()).toEqual([]);
  });

  it('is ordered by the booking’s check-in, then by UID', () => {
    const calendar = linked(A);
    calendar.take(new Id('late'), ['2027-03-10'], { at });
    calendar.take(new Id('early'), ['2027-03-05'], { at });
    calendar.syncOutsideCalendar(A, ics(['b', '20270310', '20270311'], ['a', '20270305', '20270306']), at);
    calendar.recogniseConflicts();

    expect(calendar.calendarConflicts().map(conflict => [conflict.bookingId, conflict.uid])).toEqual([
      ['early', 'a'],
      ['late', 'b'],
    ]);
  });

  it('is no conflict for an event on nights no booking takes', () => {
    const calendar = linked(A);
    calendar.syncOutsideCalendar(A, ics(['x', '20270304', '20270307']), at);
    calendar.recogniseConflicts();
    expect(calendar.calendarConflicts()).toEqual([]);
    expect(announcements(calendar)).toEqual([]);
  });
});
