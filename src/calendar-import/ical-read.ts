import { DAY_MS, dateText, dayOf } from '../dates';

/** An event read from an outside calendar: its UID, its first night, and the day after its last night (`YYYY-MM-DD`). */
export interface ImportedEvent {
  uid: string;
  firstNight: string;
  endNight: string;
}

const DATE_VALUE = /^(\d{4})(\d{2})(\d{2})$/;

/** A `YYYYMMDD` date as `YYYY-MM-DD`, or `undefined` when it is not a real day written that way. */
function dateOf(value: string): string | undefined {
  const match = DATE_VALUE.exec(value);
  if (match === null) {
    return undefined;
  }
  const text = `${match[1]}-${match[2]}-${match[3]}`;
  return dayOf(text) === undefined ? undefined : text;
}

/**
 * Reads an iCalendar file (request 96): its lines end with CRLF or LF, its first is `BEGIN:VCALENDAR` and its last `END:VCALENDAR`.
 * Answers `undefined` when the text is not such a file. From each event between `BEGIN:VEVENT` and `END:VEVENT` only `UID:`,
 * `DTSTART;VALUE=DATE:YYYYMMDD` and `DTEND;VALUE=DATE:YYYYMMDD` are read (a component inside the event, such as an alarm, is not the
 * event's). An event without `DTEND` is one night. An event with no UID, a date not written that way, or a `DTEND` not after its
 * `DTSTART`, is left out.
 */
export function readCalendar(text: string): ImportedEvent[] | undefined {
  const lines = text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .filter(line => line !== '');
  if (lines[0] !== 'BEGIN:VCALENDAR' || lines[lines.length - 1] !== 'END:VCALENDAR') {
    return undefined;
  }
  const events: ImportedEvent[] = [];
  let event: { uid?: string; start?: string; end?: string; malformed: boolean } | undefined;
  let depth = 0;
  for (const line of lines.slice(1, -1)) {
    if (event === undefined) {
      if (line === 'BEGIN:VEVENT') {
        event = { malformed: false };
        depth = 0;
      }
      continue;
    }
    if (line.startsWith('BEGIN:')) {
      depth += 1;
    } else if (depth > 0) {
      if (line.startsWith('END:')) depth -= 1;
    } else if (line === 'END:VEVENT') {
      const read = finished(event);
      if (read !== undefined) events.push(read);
      event = undefined;
    } else if (line.startsWith('UID:')) {
      event.uid = line.slice('UID:'.length).trim();
    } else if (line.startsWith('DTSTART')) {
      event.start = line.startsWith('DTSTART;VALUE=DATE:')
        ? dateOf(line.slice('DTSTART;VALUE=DATE:'.length))
        : undefined;
      if (event.start === undefined) event.malformed = true;
    } else if (line.startsWith('DTEND')) {
      event.end = line.startsWith('DTEND;VALUE=DATE:') ? dateOf(line.slice('DTEND;VALUE=DATE:'.length)) : undefined;
      if (event.end === undefined) event.malformed = true;
    }
  }
  return events;
}

function finished(event: {
  uid?: string;
  start?: string;
  end?: string;
  malformed: boolean;
}): ImportedEvent | undefined {
  if (event.malformed || event.uid === undefined || event.uid === '' || event.start === undefined) {
    return undefined;
  }
  const end = event.end ?? dateText((dayOf(event.start) ?? NaN) + DAY_MS);
  if (end <= event.start) {
    return undefined;
  }
  return { uid: event.uid, firstNight: event.start, endNight: end };
}
