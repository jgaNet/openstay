import { readCalendar } from './ical-read';

const file = (lines: string[], eol = '\r\n') => lines.join(eol) + eol;

describe('reading an iCalendar file', () => {
  it('reads UID, DTSTART and DTEND of each event, with CRLF or LF lines', () => {
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:a@else',
      'DTSTART;VALUE=DATE:20261201',
      'DTEND;VALUE=DATE:20261204',
      'SUMMARY:Reserved',
      'END:VEVENT',
      'END:VCALENDAR',
    ];
    const expected = [{ uid: 'a@else', firstNight: '2026-12-01', endNight: '2026-12-04' }];
    expect(readCalendar(file(lines))).toEqual(expected);
    expect(readCalendar(file(lines, '\n'))).toEqual(expected);
  });

  it('takes an event without DTEND as one night', () => {
    const text = file([
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:x',
      'DTSTART;VALUE=DATE:20261231',
      'END:VEVENT',
      'END:VCALENDAR',
    ]);
    expect(readCalendar(text)).toEqual([{ uid: 'x', firstNight: '2026-12-31', endNight: '2027-01-01' }]);
  });

  it.each([
    ['no UID', ['DTSTART;VALUE=DATE:20261201', 'DTEND;VALUE=DATE:20261202']],
    ['an empty UID', ['UID:', 'DTSTART;VALUE=DATE:20261201']],
    ['no DTSTART', ['UID:x', 'DTEND;VALUE=DATE:20261202']],
    ['a date with a time', ['UID:x', 'DTSTART:20261201T150000Z', 'DTEND;VALUE=DATE:20261203']],
    ['an end with a time', ['UID:x', 'DTSTART;VALUE=DATE:20261201', 'DTEND:20261203T100000Z']],
    ['a day that does not exist', ['UID:x', 'DTSTART;VALUE=DATE:20260230']],
    ['a date written otherwise', ['UID:x', 'DTSTART;VALUE=DATE:2026-12-01']],
    ['an end on its start', ['UID:x', 'DTSTART;VALUE=DATE:20261201', 'DTEND;VALUE=DATE:20261201']],
    ['an end before its start', ['UID:x', 'DTSTART;VALUE=DATE:20261201', 'DTEND;VALUE=DATE:20261130']],
  ])('ignores an event with %s', (_, properties) => {
    const text = file(['BEGIN:VCALENDAR', 'BEGIN:VEVENT', ...properties, 'END:VEVENT', 'END:VCALENDAR']);
    expect(readCalendar(text)).toEqual([]);
  });

  it('reads nothing of a component inside an event', () => {
    const text = file([
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:x',
      'DTSTART;VALUE=DATE:20261201',
      'BEGIN:VALARM',
      'DTEND;VALUE=DATE:20261210',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ]);
    expect(readCalendar(text)).toEqual([{ uid: 'x', firstNight: '2026-12-01', endNight: '2026-12-02' }]);
  });

  it.each([
    ['an empty body', ''],
    ['an HTML page', '<html><body>Not found</body></html>'],
    ['a calendar with no end', 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nEND:VEVENT\r\n'],
    ['JSON', '{"events":[]}'],
  ])('answers undefined for %s', (_, text) => {
    expect(readCalendar(text)).toBeUndefined();
  });

  it('reads an empty calendar as no events', () => {
    expect(readCalendar('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n')).toEqual([]);
  });
});
