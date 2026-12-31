import { TripCalendarSource } from './ReadModels';
import { addDays } from './TripRules';

/** A text of an iCalendar property, escaped as RFC 5545 says. */
function text(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** A line folded at 75 octets, the next ones starting with a space (RFC 5545, 3.1). */
function fold(line: string): string {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let start = 0;
  let limit = 75;
  while (start < bytes.length) {
    let end = Math.min(start + limit, bytes.length);
    // Never cut inside a character: a continuation byte is 10xxxxxx.
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
    parts.push(bytes.subarray(start, end).toString('utf8'));
    start = end;
    limit = 74;
  }
  return parts.join('\r\n ');
}

const date = (day: string) => day.replace(/-/g, '');

/** A local time on a day, floating (no time zone): the visit is at that hour wherever the place is. */
function localTime(day: string, time: string, plusMinutes = 0): string {
  const [hours, minutes] = time.split(':').map(Number);
  const total = hours * 60 + minutes + plusMinutes;
  const dayOf = addDays(day, Math.floor(total / 1440));
  const within = total % 1440;
  const hh = String(Math.floor(within / 60)).padStart(2, '0');
  const mm = String(within % 60).padStart(2, '0');
  return `${date(dayOf)}T${hh}${mm}00`;
}

/** A stay booked elsewhere, as a calendar says it: « Booked elsewhere », then what the members gave of it. */
function elsewhere(stay: { name: string | null; address: string | null; reference: string | null }): string {
  return ['Booked elsewhere', stay.name, stay.address, stay.reference]
    .filter((part): part is string => part !== null)
    .join('\n');
}

/** The alarm of a visit at a time, that many minutes before it (RFC 5545, 3.6.6); none for a visit of the whole day. */
function alarm(visit: { title: string; time?: string | null }, minutes: number | undefined): string[] {
  if (!visit.time || !minutes) return [];
  return ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${text(visit.title)}`, `TRIGGER:-PT${minutes}M`, 'END:VALARM'];
}

/**
 * A trip as an iCalendar file (RFC 5545, ADR 179): each stage an event over its nights, each visit an event at its time (for its
 * duration, an hour if none is given) or over its day. UIDs are the stages' and visits' own ids, so that a calendar following the
 * link sees them move rather than doubled. A visit at a time the member asked to be reminded of carries an alarm that many minutes
 * before it (the storm visit-reminders): the calendar following their own link warns them.
 */
export function renderTripCalendar(source: TripCalendarSource, at: Date): string {
  const stamp = `${at.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Akoste//Trips//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${text(source.name)}`,
  ];
  for (const stage of source.stages) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:stage-${stage.id}@akoste`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${date(stage.checkIn)}`,
      `DTEND;VALUE=DATE:${date(stage.checkOut)}`,
      `SUMMARY:${text(`${stage.place.name}${stage.bookingCancelled ? ' (booking cancelled)' : ''}`)}`,
      `LOCATION:${text(stage.bookedElsewhere?.address ?? stage.place.name)}`,
      ...(stage.place.lat !== null && stage.place.lng !== null ? [`GEO:${stage.place.lat};${stage.place.lng}`] : []),
      ...(stage.bookedElsewhere ? [`DESCRIPTION:${text(elsewhere(stage.bookedElsewhere))}`] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  for (const visit of source.visits) {
    const when = visit.time
      ? [
          `DTSTART:${localTime(visit.day, visit.time)}`,
          `DTEND:${localTime(visit.day, visit.time, visit.duration ?? 60)}`,
        ]
      : [`DTSTART;VALUE=DATE:${date(visit.day)}`, `DTEND;VALUE=DATE:${date(addDays(visit.day, 1))}`];
    const booked =
      visit.reservation === 'booked'
        ? `Booked${visit.reservationRef ? `: ${visit.reservationRef}` : ''}`
        : visit.reservation === 'needed'
          ? 'To book'
          : null;
    const description = [booked, visit.note, visit.url].filter((part): part is string => part !== null).join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:visit-${visit.id}@akoste`,
      `DTSTAMP:${stamp}`,
      ...when,
      `SUMMARY:${text(visit.title)}`,
      ...(visit.place ? [`LOCATION:${text(visit.place.name)}`] : []),
      ...(visit.place && visit.place.lat !== null && visit.place.lng !== null
        ? [`GEO:${visit.place.lat};${visit.place.lng}`]
        : []),
      ...(description ? [`DESCRIPTION:${text(description)}`] : []),
      ...(visit.url ? [`URL:${visit.url}`] : []),
      ...alarm(visit, source.reminders?.[visit.id]),
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(line => `${fold(line)}\r\n`).join('');
}
