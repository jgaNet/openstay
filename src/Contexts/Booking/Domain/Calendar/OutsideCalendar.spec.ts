import { OutsideCalendarUrls, readOutsideCalendar } from './OutsideCalendar';

const ics = (...lines: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...lines, 'END:VCALENDAR', ''].join('\r\n');

describe('The addresses of outside calendars', () => {
  it('keeps up to 10 https addresses, in the order given, each once', () => {
    const urls = OutsideCalendarUrls.create(['https://a.test/x.ics', 'https://b.test/y', 'https://a.test/x.ics']);
    expect(urls.isSuccess() && urls.data.value).toEqual(['https://a.test/x.ics', 'https://b.test/y']);
    expect(OutsideCalendarUrls.create([]).isSuccess()).toBe(true);
  });

  it('refuses an address that is not https, http included (ADR 157), and more than 10', () => {
    for (const address of [
      'ftp://a.test/x.ics',
      'http://a.test/x.ics',
      'HTTP://a.test/x.ics',
      'webcal://a.test/x.ics',
    ]) {
      const notHttps = OutsideCalendarUrls.create(['https://b.test/y.ics', address]);
      expect([address, notHttps.isFailure() && notHttps.error.type]).toEqual([address, 'InvalidOutsideCalendarUrl']);
    }
    const notUrl = OutsideCalendarUrls.create(['https://']);
    expect(notUrl.isFailure() && notUrl.error.type).toBe('InvalidOutsideCalendarUrl');
    const many = OutsideCalendarUrls.create(Array.from({ length: 11 }, (_, i) => `https://a.test/${i}.ics`));
    expect(many.isFailure() && many.error.type).toBe('TooManyOutsideCalendars');
  });
});

describe('Reading an outside calendar', () => {
  it('reads UID, DTSTART and DTEND of each event, with CRLF or LF', () => {
    const body = ics(
      'BEGIN:VEVENT',
      'UID:one',
      'SUMMARY:Reserved',
      'DTSTART;VALUE=DATE:20270301',
      'DTEND;VALUE=DATE:20270304',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:two',
      'DTSTART;VALUE=DATE:20270310',
      'END:VEVENT',
    );
    const expected = [
      { uid: 'one', start: '2027-03-01', end: '2027-03-04' },
      { uid: 'two', start: '2027-03-10', end: '2027-03-11' },
    ];
    expect(readOutsideCalendar(body)).toEqual(expected);
    expect(readOutsideCalendar(body.replace(/\r\n/g, '\n'))).toEqual(expected);
  });

  it('ignores an event with no UID, with dates written otherwise, or ending where it starts', () => {
    const body = ics(
      'BEGIN:VEVENT',
      'DTSTART;VALUE=DATE:20270301',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:timed',
      'DTSTART:20270301T150000Z',
      'DTEND:20270302T110000Z',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:bad-end',
      'DTSTART;VALUE=DATE:20270301',
      'DTEND;VALUE=DATE:2027-03-02',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:backwards',
      'DTSTART;VALUE=DATE:20270305',
      'DTEND;VALUE=DATE:20270305',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:no-such-day',
      'DTSTART;VALUE=DATE:20270230',
      'END:VEVENT',
    );
    expect(readOutsideCalendar(body)).toEqual([]);
  });

  it('reads nothing from a body that is not a calendar', () => {
    expect(readOutsideCalendar('<html>Not found</html>')).toBeNull();
    expect(readOutsideCalendar('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n')).toBeNull();
    expect(readOutsideCalendar('')).toBeNull();
  });
});
