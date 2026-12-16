import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { DAY_MS, nightOf, parseDay } from '@Contexts/Booking/Domain/Night';

import { InvalidOutsideCalendarUrl, TooManyOutsideCalendars } from './CalendarExceptions';

/**
 * The addresses of the outside calendars a listing follows (feature 96): at most 10, each an `https://` URL (ADR 157: an address a
 * person gives is fetched over https only), in the order the host gave them. An address given twice is followed once, at its first
 * place. A link kept before ADR 157 as `http://` is followed at its `https://` address from the next start (ADR 160); one whose
 * listing already follows that https address is kept as it was, never fetched, and read as `unreachable`.
 */
export class OutsideCalendarUrls extends ValueObject<string[]> {
  static readonly MAX = 10;

  static create(raw: unknown): IResult<OutsideCalendarUrls> {
    if (!Array.isArray(raw)) return Result.fail(new InvalidOutsideCalendarUrl(raw));
    const urls: string[] = [];
    for (const each of raw) {
      if (!isOutsideCalendarUrl(each)) return Result.fail(new InvalidOutsideCalendarUrl(each));
      if (!urls.includes(each)) urls.push(each);
    }
    if (urls.length > OutsideCalendarUrls.MAX) return Result.fail(new TooManyOutsideCalendars(urls.length));
    return Result.ok(new OutsideCalendarUrls(urls));
  }

  protected equalsValue(a: string[], b: string[]): boolean {
    return a.length === b.length && a.every((url, i) => url === b[i]);
  }
}

function isOutsideCalendarUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !/^https:\/\//i.test(raw)) return false;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && url.hostname !== '';
  } catch {
    return false;
  }
}

/**
 * Why the last fetch of an outside calendar failed, in words the host can act on (the calendar-sync-health storm): `unreachable`, the
 * address did not answer, or not with a success; `notACalendar`, it answered something that is not an iCalendar file. A read clears it.
 */
export type OutsideCalendarFailure = 'unreachable' | 'notACalendar';

/** How long a link may go without a successful read before its host is told it stopped answering: six hours (calendar-sync-health). */
export const STOPPED_ANSWERING_AFTER_MS = 6 * 60 * 60 * 1000;

/** One event an outside calendar holds, as it was read: its UID, its first night and the day after its last (YYYY-MM-DD). */
export interface OutsideEvent {
  uid: string;
  start: string;
  end: string;
}

const DATE = /^(\d{4})(\d{2})(\d{2})$/;

function dayOfIcal(raw: string): string | null {
  const parts = DATE.exec(raw);
  if (!parts) return null;
  const day = `${parts[1]}-${parts[2]}-${parts[3]}`;
  return parseDay(day) ? day : null;
}

/**
 * The events of an iCalendar file, read as feature 96 says: the body is `BEGIN:VCALENDAR` … `END:VCALENDAR`, lines ending
 * with CRLF or LF; from each event, `UID:`, `DTSTART;VALUE=DATE:YYYYMMDD` and `DTEND;VALUE=DATE:YYYYMMDD` are read, and
 * nothing else. An event with no DTEND is one night; an event with no UID, with dates not written that way, or with a DTEND
 * not after its DTSTART is left out. A body that is not a calendar is null: nothing is read from it.
 */
export function readOutsideCalendar(body: string): OutsideEvent[] | null {
  const lines = body.split(/\r?\n/);
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  if (lines[0] !== 'BEGIN:VCALENDAR' || lines[lines.length - 1] !== 'END:VCALENDAR') return null;

  const events: OutsideEvent[] = [];
  let current: { uid?: string; start?: string | null; end?: string | null } | null = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      current = {};
    } else if (line === 'END:VEVENT') {
      if (current) {
        const event = eventOf(current);
        if (event) events.push(event);
      }
      current = null;
    } else if (current) {
      if (line.startsWith('UID:')) current.uid = line.slice('UID:'.length);
      else if (line.startsWith('DTSTART')) current.start = dateOf(line, 'DTSTART');
      else if (line.startsWith('DTEND')) current.end = dateOf(line, 'DTEND');
    }
  }
  return events;
}

/** The date of a `NAME;VALUE=DATE:YYYYMMDD` line, or null for a date written any other way. */
function dateOf(line: string, name: string): string | null {
  const prefix = `${name};VALUE=DATE:`;
  return line.startsWith(prefix) ? dayOfIcal(line.slice(prefix.length)) : null;
}

function eventOf(read: { uid?: string; start?: string | null; end?: string | null }): OutsideEvent | null {
  if (!read.uid || !read.start) return null;
  if (read.end === null) return null;
  const end = read.end ?? nightOf(new Date((parseDay(read.start) as Date).getTime() + DAY_MS));
  if (end <= read.start) return null;
  return { uid: read.uid, start: read.start, end };
}
