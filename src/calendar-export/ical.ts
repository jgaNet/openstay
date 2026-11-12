import { DAY_MS, dateText, dayOf } from '../dates';

/** An event of a calendar file: its id, the first night (`start`), the day after its last night (`end`), and what it says. */
export interface CalendarEvent {
  uid: string;
  /** `YYYY-MM-DD`: the first night. */
  start: string;
  /** `YYYY-MM-DD`: the day after the last night. */
  end: string;
  summary: 'Booked' | 'Blocked';
}

/** A run of consecutive nights: its first night and its last, both `YYYY-MM-DD`. */
export interface NightRun {
  first: string;
  last: string;
}

/** `YYYY-MM-DD` as iCalendar writes a date: `YYYYMMDD`. */
export function icalDate(date: string): string {
  return date.replace(/-/g, '');
}

/** The time `now` (milliseconds) as iCalendar writes a UTC date-time: `YYYYMMDDTHHMMSSZ`. */
export function icalStamp(now: number): string {
  return new Date(now)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

/**
 * The runs of consecutive nights in `nights` (`YYYY-MM-DD`, in any order, none twice), in date order, each run's last night
 * being `today` or later. A run that ended before `today` is left out.
 */
export function nightRuns(nights: string[], today: string): NightRun[] {
  const sorted = [...nights].sort();
  const runs: NightRun[] = [];
  for (const night of sorted) {
    const current = runs[runs.length - 1];
    if (current !== undefined && (dayOf(night) ?? NaN) - (dayOf(current.last) ?? NaN) === DAY_MS) {
      current.last = night;
    } else {
      runs.push({ first: night, last: night });
    }
  }
  return runs.filter(run => run.last >= today);
}

/** The day after `date` (`YYYY-MM-DD`), as `YYYY-MM-DD`. */
export function dayAfter(date: string): string {
  return dateText((dayOf(date) ?? NaN) + DAY_MS);
}

/**
 * A calendar file (RFC 5545): the header, one event per entry, then the footer, every line ending with CRLF. The events are written
 * in the order given. Only the dates and what the event is are in it, never who booked it.
 */
export function calendarFile(events: CalendarEvent[], stamp: string): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OpenStay//Calendar//EN'];
  for (const event of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${event.uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icalDate(event.start)}`,
      `DTEND;VALUE=DATE:${icalDate(event.end)}`,
      `SUMMARY:${event.summary}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(line => `${line}\r\n`).join('');
}
