import { Id } from '@Architecture/Domain';

import { ListingCalendar } from './ListingCalendar';
import { OutsideCalendarUrls } from './OutsideCalendar';

const host = { id: new Id('host-1'), managesOrganisation: false };
const linkedAt = new Date('2027-03-01T12:00:00Z');
const A = 'https://a.test/a.ics';
const B = 'https://b.test/b.ics';
const HOUR_MS = 3_600_000;
const after = (from: Date, hours: number, ms = 0) => new Date(from.getTime() + hours * HOUR_MS + ms);
const CALENDAR = 'BEGIN:VCALENDAR\r\nEND:VCALENDAR';

function linked(...urls: string[]): ListingCalendar {
  const calendar = ListingCalendar.create({ listingId: 'listing-1', hostId: host.id });
  calendar.linkOutsideCalendars(host, OutsideCalendarUrls.create(urls).data as OutsideCalendarUrls, linkedAt);
  calendar.pullDomainEvents();
  return calendar;
}

/** The facts the calendar recorded since the last call, by name, with their payload. */
const recorded = (calendar: ListingCalendar) =>
  calendar
    .pullDomainEvents()
    .map(event => [event.constructor.name, event.payload] as [string, Record<string, unknown>]);

const names = (calendar: ListingCalendar) => recorded(calendar).map(([name]) => name);

/** The calendar as storage gives it back: the outage that makes the fact once is part of what is stored. */
const stored = (calendar: ListingCalendar) => ListingCalendar.fromSnapshot(calendar.toSnapshot());

describe('The reason a link last failed (the calendar-sync-health storm)', () => {
  it('is none until a fetch fails, unreachable without an answer, notACalendar for a body that is not one', () => {
    const calendar = linked(A);
    expect(calendar.importedCalendars()[0].reason).toBeNull();

    calendar.syncOutsideCalendar(A, null, after(linkedAt, 1));
    expect(calendar.importedCalendars()[0].reason).toBe('unreachable');

    calendar.syncOutsideCalendar(A, '<html>Not found</html>', after(linkedAt, 2));
    expect(calendar.importedCalendars()[0].reason).toBe('notACalendar');
    expect(stored(calendar).importedCalendars()[0].reason).toBe('notACalendar');
  });

  it('is cleared by a read', () => {
    const calendar = linked(A);
    calendar.syncOutsideCalendar(A, null, after(linkedAt, 1));
    calendar.syncOutsideCalendar(A, CALENDAR, after(linkedAt, 2));
    expect(calendar.importedCalendars()[0]).toEqual({
      url: A,
      lastAttemptAt: after(linkedAt, 2).toISOString(),
      lastSyncAt: after(linkedAt, 2).toISOString(),
      reason: null,
    });
  });

  it('is kept for each link apart', () => {
    const calendar = linked(A, B);
    calendar.syncOutsideCalendar(A, CALENDAR, after(linkedAt, 1));
    calendar.syncOutsideCalendar(B, null, after(linkedAt, 1));
    expect(calendar.importedCalendars().map(each => each.reason)).toEqual([null, 'unreachable']);
  });
});

describe('A link that stops answering (the calendar-sync-health storm)', () => {
  it('records nothing before six hours without a read', () => {
    const calendar = linked(A);
    calendar.syncOutsideCalendar(A, CALENDAR, linkedAt);
    calendar.pullDomainEvents();

    calendar.syncOutsideCalendar(A, null, after(linkedAt, 6, -1));
    expect(recorded(calendar)).toEqual([]);
  });

  it('records it at six hours since its last read, with the reason and when it last answered', () => {
    const calendar = linked(A);
    const read = after(linkedAt, 1);
    calendar.syncOutsideCalendar(A, CALENDAR, read);
    calendar.pullDomainEvents();

    calendar.syncOutsideCalendar(A, 'oops', after(read, 6));
    const [[name, payload]] = recorded(calendar);
    expect(name).toBe('OutsideCalendarStoppedAnsweringEvent');
    expect(payload).toEqual({
      id: expect.any(String),
      listingId: 'listing-1',
      hostId: 'host-1',
      url: A,
      reason: 'notACalendar',
      lastAnsweredAt: read.toISOString(),
    });
  });

  it('records it after six hours as well, when no sweep ran in between', () => {
    const calendar = linked(A);
    calendar.syncOutsideCalendar(A, CALENDAR, linkedAt);
    calendar.pullDomainEvents();

    calendar.syncOutsideCalendar(A, null, after(linkedAt, 30));
    expect(names(calendar)).toEqual(['OutsideCalendarStoppedAnsweringEvent']);
  });

  it('counts from when it was linked when it never answered, and says it never did', () => {
    const calendar = linked(A);
    calendar.syncOutsideCalendar(A, null, after(linkedAt, 5));
    expect(recorded(calendar)).toEqual([]);

    calendar.syncOutsideCalendar(A, null, after(linkedAt, 6));
    const [[name, payload]] = recorded(calendar);
    expect(name).toBe('OutsideCalendarStoppedAnsweringEvent');
    expect(payload).toMatchObject({ url: A, reason: 'unreachable', lastAnsweredAt: null });
  });

  it('records it once per outage, even read back from storage', () => {
    let calendar = linked(A);
    calendar.syncOutsideCalendar(A, null, after(linkedAt, 7));
    expect(names(calendar)).toEqual(['OutsideCalendarStoppedAnsweringEvent']);

    calendar.syncOutsideCalendar(A, null, after(linkedAt, 8));
    calendar = stored(calendar);
    calendar.syncOutsideCalendar(A, 'still not', after(linkedAt, 20));
    calendar.syncOutsideCalendar(A, null, after(linkedAt, 40));
    expect(recorded(calendar)).toEqual([]);
  });

  it('records that it answers again on the first read after the outage, once, and a later outage is told again', () => {
    let calendar = linked(A);
    calendar.syncOutsideCalendar(A, null, after(linkedAt, 7));
    const [[, stopped]] = recorded(calendar);

    calendar = stored(calendar);
    calendar.syncOutsideCalendar(A, CALENDAR, after(linkedAt, 9));
    const [[name, payload]] = recorded(calendar);
    expect(name).toBe('OutsideCalendarAnsweringAgainEvent');
    expect(payload).toEqual({
      id: expect.any(String),
      listingId: 'listing-1',
      hostId: 'host-1',
      url: A,
      reason: 'unreachable',
      lastAnsweredAt: after(linkedAt, 9).toISOString(),
    });
    expect(payload.id).not.toBe(stopped.id);

    calendar.syncOutsideCalendar(A, CALENDAR, after(linkedAt, 10));
    expect(recorded(calendar)).toEqual([]);

    calendar.syncOutsideCalendar(A, null, after(linkedAt, 15));
    expect(recorded(calendar)).toEqual([]);
    calendar.syncOutsideCalendar(A, null, after(linkedAt, 16));
    const [[again, next]] = recorded(calendar);
    expect(again).toBe('OutsideCalendarStoppedAnsweringEvent');
    expect(next.id).not.toBe(stopped.id);
    expect(next.lastAnsweredAt).toBe(after(linkedAt, 10).toISOString());
  });

  it('records nothing for a read that was never preceded by an outage', () => {
    const calendar = linked(A);
    calendar.syncOutsideCalendar(A, null, after(linkedAt, 2));
    calendar.syncOutsideCalendar(A, CALENDAR, after(linkedAt, 3));
    expect(names(calendar)).toEqual([]);
  });

  it('counts a link added later from its own linking, and a link kept keeps its own', () => {
    const calendar = linked(A);
    const later = after(linkedAt, 5);
    calendar.linkOutsideCalendars(host, OutsideCalendarUrls.create([A, B]).data as OutsideCalendarUrls, later);
    calendar.pullDomainEvents();

    calendar.syncOutsideCalendar(A, null, after(linkedAt, 6));
    calendar.syncOutsideCalendar(B, null, after(linkedAt, 6));
    expect(recorded(calendar).map(([, payload]) => payload.url)).toEqual([A]);

    calendar.syncOutsideCalendar(B, null, after(later, 6));
    expect(recorded(calendar).map(([, payload]) => payload.url)).toEqual([B]);
  });

  it('counts a link stored before its linking was kept from the first sweep that sees it', () => {
    const snapshot = linked(A).toSnapshot();
    const legacy = ListingCalendar.fromSnapshot({
      ...snapshot,
      outsideCalendars: snapshot.outsideCalendars!.map(({ url, lastAttemptAt, lastSyncAt, nights }) => ({
        url,
        lastAttemptAt,
        lastSyncAt,
        nights,
      })),
    });
    const seen = after(linkedAt, 100);
    legacy.syncOutsideCalendar(A, null, seen);
    expect(names(legacy)).toEqual([]);
    legacy.syncOutsideCalendar(A, null, after(seen, 6));
    expect(names(legacy)).toEqual(['OutsideCalendarStoppedAnsweringEvent']);
  });
});
