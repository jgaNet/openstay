import { CalendarFile, CalendarFileEvent, CalendarSource } from './CalendarReadModels';

const DAY_MS = 86_400_000;

/** The day after a night, YYYY-MM-DD. */
function dayAfter(night: string): string {
  return new Date(Date.parse(`${night}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
}

/** The runs of consecutive nights of a sorted list: each run's first and last night. */
function runsOf(nights: string[]): { first: string; last: string }[] {
  const runs: { first: string; last: string }[] = [];
  for (const night of nights) {
    const run = runs[runs.length - 1];
    if (run && dayAfter(run.last) === night) run.last = night;
    else runs.push({ first: night, last: night });
  }
  return runs;
}

/**
 * The calendar file of a listing at `at` (feature 95): one event per booking that holds nights, a confirmed one or a request
 * still waiting, and one per run of blocked nights whose last night is today or later. A traveller's hold is not in the file,
 * nor a request whose hold has run out. A booking's UID is its own id, so it stays the same when its dates move; the file
 * says only the dates.
 */
export function calendarFileOf(source: CalendarSource, at: Date): CalendarFile {
  const today = at.toISOString().slice(0, 10);

  const nightsOf = new Map<string, string[]>();
  for (const each of source.bookedNights) {
    if (each.heldFor !== null) continue;
    if (each.heldUntil !== null && new Date(each.heldUntil).getTime() <= at.getTime()) continue;
    nightsOf.set(each.bookingId, [...(nightsOf.get(each.bookingId) ?? []), each.night]);
  }

  const events: CalendarFileEvent[] = [];
  for (const [bookingId, nights] of nightsOf) {
    const sorted = [...nights].sort();
    events.push({
      uid: `booking-${bookingId}@openstay`,
      start: sorted[0],
      end: dayAfter(sorted[sorted.length - 1]),
      summary: 'Booked',
    });
  }

  for (const run of runsOf([...source.blockedNights].sort())) {
    if (run.last < today) continue;
    events.push({
      uid: `blocked-${source.listingId}-${run.first}@openstay`,
      start: run.first,
      end: dayAfter(run.last),
      summary: 'Blocked',
    });
  }

  events.sort((a, b) =>
    a.start !== b.start ? (a.start < b.start ? -1 : 1) : a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0,
  );
  return { stamp: at.toISOString(), events };
}

/**
 * The iCalendar text of a calendar file (RFC 5545): CRLF lines, the events' dates written as DATE values, and the stamp
 * written as a UTC time, YYYYMMDDTHHMMSSZ.
 */
export function renderCalendarFile(file: CalendarFile): string {
  const stamp = `${file.stamp.replace(/[-:]/g, '').slice(0, 15)}Z`;
  const date = (night: string) => night.replace(/-/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Port Ouvert//Calendar//EN'];
  for (const event of file.events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${event.uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${date(event.start)}`,
      `DTEND;VALUE=DATE:${date(event.end)}`,
      `SUMMARY:${event.summary}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(line => `${line}\r\n`).join('');
}
