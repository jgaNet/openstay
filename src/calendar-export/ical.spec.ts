import { calendarFile, dayAfter, icalDate, icalStamp, nightRuns } from './ical';

describe('the iCalendar helpers', () => {
  it('writes a date as YYYYMMDD and a time as YYYYMMDDTHHMMSSZ', () => {
    expect(icalDate('2026-11-12')).toBe('20261112');
    expect(icalStamp(Date.UTC(2026, 10, 2, 3, 4, 5, 678))).toBe('20261102T030405Z');
  });

  it('groups consecutive nights into runs, in date order, and leaves out runs that ended before today', () => {
    const nights = ['2026-05-03', '2026-05-01', '2026-05-02', '2026-05-10', '2026-04-30', '2026-06-01'];
    expect(nightRuns(nights, '2026-05-02')).toEqual([
      { first: '2026-04-30', last: '2026-05-03' },
      { first: '2026-05-10', last: '2026-05-10' },
      { first: '2026-06-01', last: '2026-06-01' },
    ]);
    expect(nightRuns(nights, '2026-05-03')).toEqual([
      { first: '2026-04-30', last: '2026-05-03' },
      { first: '2026-05-10', last: '2026-05-10' },
      { first: '2026-06-01', last: '2026-06-01' },
    ]);
    expect(nightRuns(nights, '2026-05-04')).toEqual([
      { first: '2026-05-10', last: '2026-05-10' },
      { first: '2026-06-01', last: '2026-06-01' },
    ]);
  });

  it('answers the day after a date, across a month end', () => {
    expect(dayAfter('2026-02-28')).toBe('2026-03-01');
    expect(dayAfter('2026-12-31')).toBe('2027-01-01');
  });

  it('writes a file of CRLF lines with the header, the events and the footer', () => {
    const file = calendarFile(
      [{ uid: 'a@openstay', start: '2026-05-01', end: '2026-05-03', summary: 'Booked' }],
      '20260501T000000Z',
    );
    expect(file).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//OpenStay//Calendar//EN',
        'BEGIN:VEVENT',
        'UID:a@openstay',
        'DTSTAMP:20260501T000000Z',
        'DTSTART;VALUE=DATE:20260501',
        'DTEND;VALUE=DATE:20260503',
        'SUMMARY:Booked',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    );
  });
});
