import { clockIso } from '../clock';
import type { Database } from '../database';
import { Refusal } from '../errors';
import type { Listings } from '../listings/listings';
import { inTransaction } from '../transactions';
import type { CalendarConflicts } from './conflicts';
import { ImportedEvent, readCalendar } from './ical-read';

/** The most outside calendars a listing imports. */
export const MAX_IMPORTED_CALENDARS = 10;
/** How long a fetch of an outside calendar may take before it counts as failed, in milliseconds, unless the application says otherwise. */
export const DEFAULT_IMPORT_TIMEOUT_MS = 10_000;
/** The longest an address may be. */
const MAX_URL_LENGTH = 2048;
/** The largest body read as a calendar: anything larger is not one. */
const MAX_BODY_BYTES = 5_000_000;
/** How many addresses a sweep fetches at once. */
const FETCHES_AT_ONCE = 8;

/** An imported calendar as it is answered: its address, and when it was last fetched and last fetched successfully. */
export interface ImportedCalendar {
  url: string;
  lastAttemptAt: string | null;
  lastSyncAt: string | null;
}

interface CalendarRow {
  listing_id: string;
  url: string;
  last_attempt_at: string | null;
  last_sync_at: string | null;
}

/** Checks a list of addresses: at most ten, each an `http://` or `https://` URL, none twice. Refused (422) otherwise. */
export function checkUrls(urls: unknown): string[] {
  if (!Array.isArray(urls)) {
    throw new Refusal(422, 'urls is a list of addresses');
  }
  if (urls.length > MAX_IMPORTED_CALENDARS) {
    throw new Refusal(422, `a listing imports at most ${MAX_IMPORTED_CALENDARS} calendars`);
  }
  for (const url of urls) {
    if (typeof url !== 'string' || url.length > MAX_URL_LENGTH || !isWebAddress(url)) {
      throw new Refusal(422, 'each address is an http:// or https:// URL');
    }
  }
  if (new Set(urls).size !== urls.length) {
    throw new Refusal(422, 'an address is given once');
  }
  return urls as string[];
}

function isWebAddress(text: string): boolean {
  if (!/^https?:\/\//i.test(text)) {
    return false;
  }
  try {
    const url = new URL(text);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
  } catch {
    return false;
  }
}

/**
 * The outside calendars of listings (request 96). The host of a listing or a manager of its organisation gives the list, which
 * replaces the one before; its host and the managers and viewers of its organisation read it. The sweep fetches each address and,
 * when the fetch succeeds, keeps the events the calendar now holds in place of those it held: which nights they block is read from
 * them at the time asked (see `imported_nights_now` in the database). A fetch that fails changes nothing but when it was attempted.
 */
export class ImportedCalendars {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
    private readonly conflicts: CalendarConflicts,
    private readonly timeoutMs: number = DEFAULT_IMPORT_TIMEOUT_MS,
  ) {}

  /** The calendars of a listing, in the order given, for its host and the members of its organisation. */
  async of(listingId: string, accountId: string): Promise<ImportedCalendar[]> {
    await this.listings.readableBy(listingId, accountId);
    return this.list(listingId);
  }

  /**
   * Replaces the calendars of a listing, for its host or a manager of its organisation. An address kept keeps its times and its
   * events; an address removed takes its events with it, which frees at once the nights only they blocked.
   */
  async replace(listingId: string, accountId: string, input: unknown): Promise<ImportedCalendar[]> {
    await this.listings.changeableBy(listingId, accountId);
    const urls = checkUrls(input);
    await inTransaction(this.database, async () => {
      await this.database
        .prepare('DELETE FROM imported_calendars WHERE listing_id = ? AND NOT (url = ANY(?::text[]))')
        .run(listingId, urls);
      for (const [position, url] of urls.entries()) {
        await this.database
          .prepare(
            `INSERT INTO imported_calendars (listing_id, url, position) VALUES (?, ?, ?)
             ON CONFLICT (listing_id, url) DO UPDATE SET position = EXCLUDED.position`,
          )
          .run(listingId, url, position);
      }
    });
    return this.list(listingId);
  }

  /**
   * Fetches every linked address, a few at a time, and keeps what each fetch brought; then records the conflicts with the bookings
   * of the listings (request 97), which every sweep does, whether or not a fetch succeeded.
   */
  async sweep(): Promise<void> {
    const rows = (await this.database
      .prepare('SELECT listing_id, url FROM imported_calendars ORDER BY listing_id, position')
      .all()) as unknown as CalendarRow[];
    let next = 0;
    const worker = async () => {
      while (next < rows.length) {
        const row = rows[next++];
        await this.sync(row.listing_id, row.url);
      }
    };
    await Promise.all(Array.from({ length: Math.min(FETCHES_AT_ONCE, rows.length) }, worker));
    await this.conflicts.refresh();
  }

  /**
   * Fetches one address and keeps the outcome. It is kept only when the address is still linked and no fetch that started later
   * was kept first: with two servers sweeping, the latest fetch is the one that stands, as with one server.
   */
  private async sync(listingId: string, url: string): Promise<void> {
    const attemptAt = clockIso();
    const events = await this.fetchEvents(url);
    await inTransaction(this.database, async () => {
      const changed = await this.database
        .prepare(
          `UPDATE imported_calendars SET last_attempt_at = ?, last_sync_at = CASE WHEN ? THEN ? ELSE last_sync_at END
            WHERE listing_id = ? AND url = ? AND (last_attempt_at IS NULL OR last_attempt_at < ?)`,
        )
        .run(attemptAt, events !== undefined, attemptAt, listingId, url, attemptAt);
      if (changed.changes === 0 || events === undefined) {
        return;
      }
      await this.database.prepare('DELETE FROM imported_events WHERE listing_id = ? AND url = ?').run(listingId, url);
      if (events.length > 0) {
        await this.database
          .prepare(
            `INSERT INTO imported_events (listing_id, url, uid, first_night, end_night)
             SELECT ?, ?, e.uid, e.first_night, e.end_night
               FROM unnest(?::text[], ?::text[], ?::text[]) AS e(uid, first_night, end_night)`,
          )
          .run(
            listingId,
            url,
            events.map(event => event.uid),
            events.map(event => event.firstNight),
            events.map(event => event.endNight),
          );
      }
    });
  }

  /** The events of the calendar at an address, or `undefined` when the fetch fails: an error, no answer in time, or not a calendar. */
  private async fetchEvents(url: string): Promise<ImportedEvent[] | undefined> {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(this.timeoutMs), redirect: 'follow' });
      if (response.status < 200 || response.status > 299) {
        await response.body?.cancel();
        return undefined;
      }
      const body = await response.text();
      if (body.length > MAX_BODY_BYTES) {
        return undefined;
      }
      return readCalendar(body);
    } catch {
      return undefined;
    }
  }

  private async list(listingId: string): Promise<ImportedCalendar[]> {
    const rows = (await this.database
      .prepare(
        'SELECT url, last_attempt_at, last_sync_at FROM imported_calendars WHERE listing_id = ? ORDER BY position',
      )
      .all(listingId)) as unknown as CalendarRow[];
    return rows.map(row => ({ url: row.url, lastAttemptAt: row.last_attempt_at, lastSyncAt: row.last_sync_at }));
  }
}
