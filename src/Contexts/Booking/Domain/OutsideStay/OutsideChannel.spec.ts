import { channelOfCalendar, collectsTouristTaxByDefault } from './OutsideChannel';

describe('The channel of a stay taken elsewhere (the outside-stays storm)', () => {
  it.each([
    ['https://www.airbnb.com/calendar/ical/123.ics?s=abc', 'airbnb'],
    ['https://www.airbnb.fr/calendar/ical/123.ics', 'airbnb'],
    ['https://admin.booking.com/hotel/hoteladmin/ical.html?t=x', 'bookingCom'],
    ['https://ical.booking.com/v1/export?t=x', 'bookingCom'],
    ['http://www.vrbo.com/icalendar/abc.ics', 'vrbo'],
    ['https://calendar.example.com/booking.ics', 'other'],
    ['https://notbooking.com/a.ics', 'other'],
    ['not an address', 'other'],
  ])('is guessed from the address of its calendar: %s is %s', (url, channel) => {
    expect(channelOfCalendar(url)).toBe(channel);
  });

  it('collects the tourist tax on airbnb, and on no other channel, until the host says otherwise', () => {
    expect(collectsTouristTaxByDefault('airbnb')).toBe(true);
    expect(collectsTouristTaxByDefault('bookingCom')).toBe(false);
    expect(collectsTouristTaxByDefault('phone')).toBe(false);
    expect(collectsTouristTaxByDefault(null)).toBe(false);
  });
});
