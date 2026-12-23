import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { OutsideCalendarFailure } from '@Contexts/Booking/Domain/Calendar/OutsideCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

export const CALENDARS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS listing_calendars (
    id TEXT NOT NULL PRIMARY KEY,
    listing_id TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS blocked_nights (
    listing_id TEXT NOT NULL,
    night TEXT NOT NULL,
    PRIMARY KEY (listing_id, night)
  );
  CREATE TABLE IF NOT EXISTS booked_nights (
    listing_id TEXT NOT NULL,
    night TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    held_until TEXT,
    held_for TEXT,
    PRIMARY KEY (listing_id, night)
  );
`;

/** The holds came after the first bookings: a night taken before them is confirmed, so it gets no hold, which is NULL. */
const HELD_UNTIL_COLUMN = `ALTER TABLE booked_nights ADD COLUMN IF NOT EXISTS held_until TEXT;`;

/** The traveller's holds came after: a night taken before them is no traveller's hold, which is NULL. */
const HELD_FOR_COLUMN = `ALTER TABLE booked_nights ADD COLUMN IF NOT EXISTS held_for TEXT;`;

/** Free stays came after (the free-hosting storm): a night taken before them was let, and counts towards the city's cap. */
const UNCAPPED_COLUMN = `ALTER TABLE booked_nights ADD COLUMN IF NOT EXISTS uncapped BOOLEAN NOT NULL DEFAULT FALSE;`;

/**
 * The secret address of a calendar came last (feature 95): a calendar made before it has none, which is NULL. Unique, so that
 * one address reads one calendar; NULLs do not clash.
 */
const CALENDAR_LINK_COLUMN = [
  `ALTER TABLE listing_calendars ADD COLUMN IF NOT EXISTS calendar_link TEXT;`,
  `CREATE UNIQUE INDEX IF NOT EXISTS listing_calendars_calendar_link ON listing_calendars (calendar_link);`,
].join('\n');

/**
 * The outside calendars a listing follows came after (feature 96): a row per address, at its place in the list, with its
 * fetches, and a row per night its events block. Kept apart from the host's blocked nights, which the export reads.
 */
const OUTSIDE_CALENDARS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS outside_calendars (
    listing_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    url TEXT NOT NULL,
    last_attempt_at TEXT,
    last_sync_at TEXT,
    PRIMARY KEY (listing_id, position)
  );
  CREATE TABLE IF NOT EXISTS imported_nights (
    listing_id TEXT NOT NULL,
    url TEXT NOT NULL,
    night TEXT NOT NULL,
    PRIMARY KEY (listing_id, url, night)
  );
`;

/**
 * The events of the outside calendars, the conflicts the last sweep recognised, and the conflicts announced came after (feature 97).
 * The events are kept in the order of each file; an announced conflict is kept for good, even once its event is gone.
 */
const CONFLICTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS outside_calendar_events (
    listing_id TEXT NOT NULL,
    url TEXT NOT NULL,
    position INTEGER NOT NULL,
    uid TEXT NOT NULL,
    start_night TEXT NOT NULL,
    end_night TEXT NOT NULL,
    PRIMARY KEY (listing_id, url, position)
  );
  CREATE TABLE IF NOT EXISTS calendar_conflicts (
    listing_id TEXT NOT NULL,
    url TEXT NOT NULL,
    uid TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    from_night TEXT NOT NULL,
    to_night TEXT NOT NULL,
    check_in TEXT NOT NULL,
    PRIMARY KEY (listing_id, url, uid, booking_id)
  );
  CREATE TABLE IF NOT EXISTS announced_conflicts (
    listing_id TEXT NOT NULL,
    url TEXT NOT NULL,
    uid TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    id TEXT NOT NULL UNIQUE,
    PRIMARY KEY (listing_id, url, uid, booking_id)
  );
`;

/**
 * The health of each outside calendar came after (the calendar-sync-health storm): when it was linked, why its last fetch failed, and
 * the outage its host was told of, while it lasts. A row kept from before has none of them, and its link counts from the next sweep.
 */
const OUTSIDE_CALENDAR_HEALTH_COLUMNS = [
  `ALTER TABLE outside_calendars ADD COLUMN IF NOT EXISTS linked_at TEXT;`,
  `ALTER TABLE outside_calendars ADD COLUMN IF NOT EXISTS failure TEXT;`,
  `ALTER TABLE outside_calendars ADD COLUMN IF NOT EXISTS outage_id TEXT;`,
].join('\n');

/**
 * The nights booked elsewhere came after (the outside-stays storm): a row per night a stay recorded by hand takes, with its stay, and per
 * past night an outside event held before it left its calendar, with none. Kept apart from the host's blocks and from the bookings'.
 */
const ELSEWHERE_NIGHTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS elsewhere_nights (
    listing_id TEXT NOT NULL,
    night TEXT NOT NULL,
    stay_id TEXT,
    PRIMARY KEY (listing_id, night)
  );
`;

/**
 * The nights the channel manager closed, apart from the host's blocks, and the restrictions of each night that restricts a stay came after
 * (the hotel-distribution storm).
 */
const CHANNEL_SCHEMA = `
  CREATE TABLE IF NOT EXISTS channel_closed_nights (
    listing_id TEXT NOT NULL,
    night TEXT NOT NULL,
    PRIMARY KEY (listing_id, night)
  );
  CREATE TABLE IF NOT EXISTS night_restrictions (
    listing_id TEXT NOT NULL,
    night TEXT NOT NULL,
    min_nights_from_arrival INTEGER,
    closed_to_arrival BOOLEAN NOT NULL,
    closed_to_departure BOOLEAN NOT NULL,
    PRIMARY KEY (listing_id, night)
  );
`;

/** The rows of a calendar that name an outside calendar's address, with what else tells two of them apart (their primary key). */
const ROWS_NAMING_AN_OUTSIDE_CALENDAR: [table: string, twin: string][] = [
  ['outside_calendar_events', 'm.position = n.position'],
  ['imported_nights', 'm.night = n.night'],
  ['calendar_conflicts', 'm.uid = n.uid AND m.booking_id = n.booking_id'],
  ['announced_conflicts', 'm.uid = n.uid AND m.booking_id = n.booking_id'],
];
const HTTPS = `'https://' || substr(n.url, 8)`;
/**
 * The outside calendars linked as `http://` before ADR 157 are followed at their `https://` address from then on (ADR 160): the
 * providers hosts link (Airbnb, Booking.com, VRBO, Google) serve the same path over https, and the sweep fetches https only. The
 * address is rewritten wherever the calendar's rows name it — its events, its imported nights, its conflicts, the conflicts announced —
 * so that what was read and announced under the old address stays the same calendar's. A listing that already follows the https
 * address keeps the http one as it was, read as `unreachable`, and so does a row whose https twin is already there. It is a
 * migration (ADR 209): it runs once. A link the https address does not answer stays `unreachable`, as
 * before, until its host gives another.
 */
const HTTPS_OUTSIDE_CALENDARS = [
  ...ROWS_NAMING_AN_OUTSIDE_CALENDAR.map(
    ([table, twin]) => `UPDATE ${table} n SET url = ${HTTPS}
     WHERE n.url ILIKE 'http://%'
       AND EXISTS (SELECT 1 FROM outside_calendars o WHERE o.listing_id = n.listing_id AND o.url = n.url)
       AND NOT EXISTS (SELECT 1 FROM outside_calendars o WHERE o.listing_id = n.listing_id AND o.url = ${HTTPS})
       AND NOT EXISTS (SELECT 1 FROM ${table} m WHERE m.listing_id = n.listing_id AND m.url = ${HTTPS} AND ${twin});`,
  ),
  // The links themselves last: the statements above read which http links are rewritten from them.
  `UPDATE outside_calendars n SET url = ${HTTPS}
     WHERE n.url ILIKE 'http://%'
       AND NOT EXISTS (SELECT 1 FROM outside_calendars o WHERE o.listing_id = n.listing_id AND o.url = ${HTTPS});`,
].join('\n');

type Row = { id: string; listing_id: string; host_id: string; version: number; calendar_link: string | null };

type Column = { name: string; type: 'text' | 'integer' | 'boolean' };
/** A table of a calendar's rows: its key after `listing_id`, and its other columns. */
type CalendarTable = { name: string; key: Column[]; values: Column[] };
const text = (name: string): Column => ({ name, type: 'text' });

const BLOCKED_NIGHTS: CalendarTable = { name: 'blocked_nights', key: [text('night')], values: [] };
const BOOKED_NIGHTS: CalendarTable = {
  name: 'booked_nights',
  key: [text('night')],
  values: [text('booking_id'), text('held_until'), text('held_for'), { name: 'uncapped', type: 'boolean' }],
};
const ELSEWHERE_NIGHTS: CalendarTable = { name: 'elsewhere_nights', key: [text('night')], values: [text('stay_id')] };
const IMPORTED_NIGHTS: CalendarTable = { name: 'imported_nights', key: [text('url'), text('night')], values: [] };
const OUTSIDE_EVENTS: CalendarTable = {
  name: 'outside_calendar_events',
  key: [text('url'), { name: 'position', type: 'integer' }],
  values: [text('uid'), text('start_night'), text('end_night')],
};
const CONFLICTS: CalendarTable = {
  name: 'calendar_conflicts',
  key: [text('url'), text('uid'), text('booking_id')],
  values: [text('from_night'), text('to_night'), text('check_in')],
};
const CHANNEL_CLOSED_NIGHTS: CalendarTable = { name: 'channel_closed_nights', key: [text('night')], values: [] };
const RESTRICTIONS: CalendarTable = {
  name: 'night_restrictions',
  key: [text('night')],
  values: [
    { name: 'min_nights_from_arrival', type: 'integer' },
    { name: 'closed_to_arrival', type: 'boolean' },
    { name: 'closed_to_departure', type: 'boolean' },
  ],
};

/**
 * The calendars in the database: one row per listing, a row per blocked night, and a row per night taken. The version is
 * the optimistic-concurrency check: a calendar read at version n is stored at n + 1 only if its row is still at n,
 * so the nights taken are written whole with it, in the same transaction.
 */
export class PostgresListingCalendars implements IListingCalendarRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare(
      'booking',
      [
        CALENDARS_SCHEMA,
        HELD_UNTIL_COLUMN,
        HELD_FOR_COLUMN,
        UNCAPPED_COLUMN,
        CALENDAR_LINK_COLUMN,
        OUTSIDE_CALENDARS_SCHEMA,
        CONFLICTS_SCHEMA,
        OUTSIDE_CALENDAR_HEALTH_COLUMNS,
        ELSEWHERE_NIGHTS_SCHEMA,
        CHANNEL_SCHEMA,
      ].join('\n'),
    );
    database.migration('2026-12-16-outside-calendars-https', 'booking', HTTPS_OUTSIDE_CALENDARS);
  }

  async findByListing(listingId: string): Promise<ListingCalendar | null> {
    // Within a transaction, the calendar is the listing's until the commit (ADR 217): who books, holds or blocks its nights waits
    // for the one who read it first, and reads what that one wrote.
    await this.database.lock(`calendar:${listingId}`);
    const row = await this.database.get<Row>('SELECT * FROM listing_calendars WHERE listing_id = ?', listingId);
    if (!row) return null;

    const nights = await this.database.all<{ night: string }>(
      'SELECT night FROM blocked_nights WHERE listing_id = ? ORDER BY night COLLATE "C"',
      listingId,
    );
    const booked = await this.database.all<{
      night: string;
      booking_id: string;
      held_until: string | null;
      held_for: string | null;
      uncapped: boolean;
    }>(
      'SELECT night, booking_id, held_until, held_for, uncapped FROM booked_nights WHERE listing_id = ? ORDER BY night COLLATE "C"',
      listingId,
    );
    const outside = await this.database.all<{
      url: string;
      last_attempt_at: string | null;
      last_sync_at: string | null;
      linked_at: string | null;
      failure: OutsideCalendarFailure | null;
      outage_id: string | null;
    }>(
      'SELECT url, last_attempt_at, last_sync_at, linked_at, failure, outage_id FROM outside_calendars WHERE listing_id = ? ORDER BY position',
      listingId,
    );
    const imported = await this.database.all<{ url: string; night: string }>(
      'SELECT url, night FROM imported_nights WHERE listing_id = ? ORDER BY night COLLATE "C"',
      listingId,
    );
    const events = await this.database.all<{ url: string; uid: string; start_night: string; end_night: string }>(
      'SELECT url, uid, start_night, end_night FROM outside_calendar_events WHERE listing_id = ? ORDER BY position',
      listingId,
    );
    const conflicts = await this.database.all<{
      url: string;
      uid: string;
      booking_id: string;
      from_night: string;
      to_night: string;
      check_in: string;
    }>(
      'SELECT url, uid, booking_id, from_night, to_night, check_in FROM calendar_conflicts WHERE listing_id = ?',
      listingId,
    );
    const announced = await this.database.all<{ url: string; uid: string; booking_id: string; id: string }>(
      'SELECT url, uid, booking_id, id FROM announced_conflicts WHERE listing_id = ?',
      listingId,
    );
    const elsewhere = await this.database.all<{ night: string; stay_id: string | null }>(
      'SELECT night, stay_id FROM elsewhere_nights WHERE listing_id = ? ORDER BY night COLLATE "C"',
      listingId,
    );
    const channelClosed = await this.database.all<{ night: string }>(
      'SELECT night FROM channel_closed_nights WHERE listing_id = ? ORDER BY night',
      listingId,
    );
    const restrictions = await this.database.all<{
      night: string;
      min_nights_from_arrival: number | null;
      closed_to_arrival: boolean;
      closed_to_departure: boolean;
    }>(
      `SELECT night, min_nights_from_arrival, closed_to_arrival, closed_to_departure
       FROM night_restrictions WHERE listing_id = ? ORDER BY night`,
      listingId,
    );
    return ListingCalendar.fromSnapshot({
      id: row.id,
      listingId: row.listing_id,
      hostId: row.host_id,
      blockedNights: nights.map(each => each.night),
      bookedNights: booked.map(each => ({
        night: each.night,
        bookingId: each.booking_id,
        heldUntil: each.held_until,
        heldFor: each.held_for,
        ...(each.uncapped ? { uncapped: true } : {}),
      })),
      calendarLink: row.calendar_link,
      outsideCalendars: outside.map(each => ({
        url: each.url,
        lastAttemptAt: each.last_attempt_at,
        lastSyncAt: each.last_sync_at,
        linkedAt: each.linked_at,
        reason: each.failure,
        outageId: each.outage_id,
        nights: imported.filter(night => night.url === each.url).map(night => night.night),
        events: events
          .filter(event => event.url === each.url)
          .map(event => ({ uid: event.uid, start: event.start_night, end: event.end_night })),
      })),
      conflicts: conflicts.map(each => ({
        url: each.url,
        uid: each.uid,
        bookingId: each.booking_id,
        from: each.from_night,
        to: each.to_night,
        checkIn: each.check_in,
      })),
      announcedConflicts: announced.map(each => ({
        url: each.url,
        uid: each.uid,
        bookingId: each.booking_id,
        id: each.id,
      })),
      elsewhereNights: elsewhere.map(each => ({ night: each.night, stayId: each.stay_id })),
      channelClosedNights: channelClosed.map(each => each.night),
      restrictions: restrictions.map(each => ({
        date: each.night,
        minNightsFromArrival: each.min_nights_from_arrival === null ? null : Number(each.min_nights_from_arrival),
        closedToArrival: Boolean(each.closed_to_arrival),
        closedToDeparture: Boolean(each.closed_to_departure),
      })),
      version: row.version,
    });
  }

  async save(calendar: ListingCalendar): Promise<IResult<undefined>> {
    const s = calendar.toSnapshot();
    const conflict = () =>
      Result.fail(
        new ConcurrencyConflictException('Booking', 'The calendar changed since it was read', {
          listingId: s.listingId,
        }),
      );

    if (calendar.version === 0) {
      try {
        await this.database.run(
          'INSERT INTO listing_calendars (id, listing_id, host_id, calendar_link, version) VALUES (?, ?, ?, ?, 1)',
          s.id,
          s.listingId,
          s.hostId,
          s.calendarLink,
        );
      } catch (error) {
        // Two first blocks of one listing race on its one row; the second is a conflict, re-decided on the first's calendar.
        // A unique violation (PostgreSQL error 23505) is that race.
        if ((error as { code?: string }).code === '23505') return conflict();
        throw error;
      }
    } else {
      const changes = await this.database.run(
        'UPDATE listing_calendars SET version = ?, calendar_link = ? WHERE listing_id = ? AND version = ?',
        calendar.version + 1,
        s.calendarLink,
        s.listingId,
        calendar.version,
      );
      if (changes === 0) return conflict();
    }

    // The version check above made this write the only one of its calendar, and holds its row until the commit: each table is
    // brought to what the calendar says in two statements, and only the rows that differ are written (ADR 215). A hold that was
    // freed, declined or kept is written as the calendar now says it is; a night nobody touched is left as it was.
    await this.#reconcile(
      s.listingId,
      BLOCKED_NIGHTS,
      s.blockedNights.map(night => [night]),
    );
    await this.#reconcile(
      s.listingId,
      BOOKED_NIGHTS,
      s.bookedNights.map(each => [
        each.night,
        each.bookingId,
        each.heldUntil,
        each.heldFor ?? null,
        each.uncapped ?? false,
      ]),
    );
    await this.#reconcile(
      s.listingId,
      ELSEWHERE_NIGHTS,
      (s.elsewhereNights ?? []).map(each => [each.night, each.stayId]),
    );

    // The outside calendars are written in place, row by row, and only the imported nights that changed: a sweep saves
    // every calendar it fetched, and a read outside the transaction must never see a list half written (feature 96).
    const outside = s.outsideCalendars ?? [];
    await this.database.run(
      'DELETE FROM outside_calendars WHERE listing_id = ? AND position >= ?',
      s.listingId,
      outside.length,
    );
    for (const [position, each] of outside.entries()) {
      await this.database.run(
        `INSERT INTO outside_calendars (listing_id, position, url, last_attempt_at, last_sync_at, linked_at, failure, outage_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (listing_id, position) DO UPDATE
         SET url = EXCLUDED.url, last_attempt_at = EXCLUDED.last_attempt_at, last_sync_at = EXCLUDED.last_sync_at,
             linked_at = EXCLUDED.linked_at, failure = EXCLUDED.failure, outage_id = EXCLUDED.outage_id`,
        s.listingId,
        position,
        each.url,
        each.lastAttemptAt,
        each.lastSyncAt,
        each.linkedAt ?? null,
        each.reason ?? null,
        each.outageId ?? null,
      );
    }
    await this.#reconcile(
      s.listingId,
      IMPORTED_NIGHTS,
      outside.flatMap(each => each.nights.map(night => [each.url, night])),
    );

    // The events and the conflicts are the sweep's, written with the calendar: a conflict a sweep no longer recognises is gone.
    await this.#reconcile(
      s.listingId,
      OUTSIDE_EVENTS,
      outside.flatMap(each =>
        (each.events ?? []).map((event, position) => [each.url, position, event.uid, event.start, event.end]),
      ),
    );
    await this.#reconcile(
      s.listingId,
      CONFLICTS,
      (s.conflicts ?? []).map(each => [each.url, each.uid, each.bookingId, each.from, each.to, each.checkIn]),
    );
    // An announced conflict is kept for good: a row is written once, and never changed or removed (feature 97).
    for (const each of s.announcedConflicts ?? []) {
      await this.database.run(
        `INSERT INTO announced_conflicts (listing_id, url, uid, booking_id, id) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (listing_id, url, uid, booking_id) DO NOTHING`,
        s.listingId,
        each.url,
        each.uid,
        each.bookingId,
        each.id,
      );
    }
    await this.#reconcile(
      s.listingId,
      CHANNEL_CLOSED_NIGHTS,
      (s.channelClosedNights ?? []).map(night => [night]),
    );
    await this.#reconcile(
      s.listingId,
      RESTRICTIONS,
      (s.restrictions ?? []).map(each => [
        each.date,
        each.minNightsFromArrival,
        each.closedToArrival,
        each.closedToDeparture,
      ]),
    );
    return Result.ok();
  }

  /**
   * Brings a listing's rows of one table to `rows` (each the table's columns in order, the key's first): deletes the rows whose key
   * is not among them, inserts the new ones, and updates a row only where a column differs (ADR 215). Two statements, whatever the
   * number of rows.
   */
  async #reconcile(listingId: string, table: CalendarTable, rows: unknown[][]): Promise<void> {
    const columns = [...table.key, ...table.values];
    const arrays = columns.map((_, i) => rows.map(row => row[i]));
    const unnest = `unnest(${columns.map(column => `?::${column.type}[]`).join(', ')}) AS r(${columns.map(c => c.name).join(', ')})`;
    const keys = table.key.map(column => column.name).join(', ');
    await this.database.run(
      `DELETE FROM ${table.name} WHERE listing_id = ? AND (${keys}) NOT IN (SELECT ${keys} FROM ${unnest})`,
      listingId,
      ...arrays,
    );
    if (rows.length === 0) return;
    const names = columns.map(column => column.name).join(', ');
    const values = table.values.map(column => column.name);
    const onConflict =
      values.length === 0
        ? 'DO NOTHING'
        : `DO UPDATE SET ${values.map(v => `${v} = EXCLUDED.${v}`).join(', ')}
           WHERE (${values.map(v => `${table.name}.${v}`).join(', ')}) IS DISTINCT FROM (${values.map(v => `EXCLUDED.${v}`).join(', ')})`;
    await this.database.run(
      `INSERT INTO ${table.name} (listing_id, ${names}) SELECT ?::text, ${names} FROM ${unnest}
       ON CONFLICT (listing_id, ${keys}) ${onConflict}`,
      listingId,
      ...arrays,
    );
  }

  async listingsWithOutsideCalendars(): Promise<string[]> {
    const rows = await this.database.all<{ listing_id: string }>(
      'SELECT DISTINCT listing_id FROM outside_calendars ORDER BY listing_id',
    );
    return rows.map(each => each.listing_id);
  }
}
