import { calendarFileOf, renderCalendarFile } from './CalendarFile';
import { CalendarSource } from './CalendarReadModels';

const at = new Date('2027-03-10T09:30:45.123Z');
const source = (overrides: Partial<CalendarSource> = {}): CalendarSource => ({
  listingId: 'listing-1',
  blockedNights: [],
  bookedNights: [],
  ...overrides,
});
const confirmed = (night: string, bookingId = 'booking-1') => ({
  night,
  bookingId,
  heldUntil: null,
  heldFor: null,
});

describe('The calendar file of a listing', () => {
  it('has one booked event per booking, from its first night to the day after its last', () => {
    const file = calendarFileOf(
      source({
        bookedNights: [
          confirmed('2027-03-12', 'booking-1'),
          confirmed('2027-03-13', 'booking-1'),
          confirmed('2027-03-20', 'booking-2'),
        ],
      }),
      at,
    );
    expect(file.events).toEqual([
      { uid: 'booking-booking-1@openstay', start: '2027-03-12', end: '2027-03-14', summary: 'Booked' },
      { uid: 'booking-booking-2@openstay', start: '2027-03-20', end: '2027-03-21', summary: 'Booked' },
    ]);
  });

  it('has one blocked event per run of consecutive blocked nights, whose last night is today or later', () => {
    const file = calendarFileOf(
      source({ blockedNights: ['2027-03-01', '2027-03-02', '2027-03-09', '2027-03-10', '2027-03-15'] }),
      at,
    );
    expect(file.events).toEqual([
      { uid: 'blocked-listing-1-2027-03-09@openstay', start: '2027-03-09', end: '2027-03-11', summary: 'Blocked' },
      { uid: 'blocked-listing-1-2027-03-15@openstay', start: '2027-03-15', end: '2027-03-16', summary: 'Blocked' },
    ]);
  });

  it('keeps a waiting request, and leaves out a traveller’s hold and a request whose hold has run out', () => {
    const file = calendarFileOf(
      source({
        bookedNights: [
          { night: '2027-03-12', bookingId: 'waiting', heldUntil: '2027-03-11T00:00:00.000Z', heldFor: null },
          { night: '2027-03-13', bookingId: 'expired', heldUntil: '2027-03-10T09:00:00.000Z', heldFor: null },
          { night: '2027-03-14', bookingId: 'traveller', heldUntil: '2027-03-12T00:00:00.000Z', heldFor: 'someone' },
        ],
      }),
      at,
    );
    expect(file.events.map(each => each.uid)).toEqual(['booking-waiting@openstay']);
  });

  it('answers the stamp as an ISO instant and renders CRLF lines with the dates and no private detail', () => {
    const file = calendarFileOf(source({ bookedNights: [confirmed('2027-03-12')] }), at);
    const text = renderCalendarFile(file);

    expect(text).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Port Ouvert//Calendar//EN',
        'BEGIN:VEVENT',
        'UID:booking-booking-1@openstay',
        'DTSTAMP:20270310T093045Z',
        'DTSTART;VALUE=DATE:20270312',
        'DTEND;VALUE=DATE:20270313',
        'SUMMARY:Booked',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    );
  });

  it('has no event for a free calendar', () => {
    expect(renderCalendarFile(calendarFileOf(source(), at))).toBe(
      'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Port Ouvert//Calendar//EN\r\nEND:VCALENDAR\r\n',
    );
  });
});
