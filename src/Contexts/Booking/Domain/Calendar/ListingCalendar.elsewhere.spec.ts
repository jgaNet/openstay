import { Id } from '@Architecture/Domain';

import { ListingCalendar } from './ListingCalendar';
import { NightRange } from './NightRange';
import { OutsideCalendarUrls } from './OutsideCalendar';

const host = { id: new Id('host-1'), managesOrganisation: false };
const at = new Date('2027-03-01T12:00:00Z');
const A = 'https://www.airbnb.com/calendar/ical/1.ics';

const nightsOf = (from: string, to: string) => (NightRange.create({ from, to }).data as NightRange).nights();
const ics = (...events: [string, string, string][]) =>
  [
    'BEGIN:VCALENDAR',
    ...events.flatMap(([uid, start, end]) => [
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTART;VALUE=DATE:${start.replace(/-/g, '')}`,
      `DTEND;VALUE=DATE:${end.replace(/-/g, '')}`,
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ].join('\n');

function calendar(): ListingCalendar {
  return ListingCalendar.create({ listingId: 'listing-1', hostId: host.id });
}

function following(...events: [string, string, string][]): ListingCalendar {
  const cal = calendar();
  cal.linkOutsideCalendars(host, OutsideCalendarUrls.create([A]).data as OutsideCalendarUrls, at);
  cal.syncOutsideCalendar(A, ics(...events), at);
  return cal;
}

describe('ListingCalendar: the nights booked elsewhere (the outside-stays storm)', () => {
  it('takes the free nights of a stay recorded by hand, which no traveller may then book, and records nothing', () => {
    const cal = calendar();
    cal.pullDomainEvents();

    expect(cal.takeElsewhere('stay-1', nightsOf('2027-04-01', '2027-04-04'), at).isSuccess()).toBe(true);

    expect(cal.givesEveryNight(['2027-04-02'], at)).toBe(false);
    expect(cal.availability(['2027-04-01', '2027-04-04'], at).map(night => night.available)).toEqual([false, true]);
    expect(cal.pullDomainEvents()).toEqual([]);
  });

  it('refuses by name a stay recorded by hand over a night that is blocked, imported, held or booked elsewhere, and takes none', () => {
    const cal = following(['e1', '2027-05-01', '2027-05-03']);
    cal.block(host, NightRange.create({ from: '2027-04-10', to: '2027-04-11' }).data as NightRange, at);
    cal.take(new Id('b1'), ['2027-06-01'], { at, heldUntil: new Date('2027-03-02T00:00:00Z') });
    cal.takeElsewhere('stay-0', ['2027-07-01'], at);

    for (const nights of [['2027-04-10'], ['2027-05-02'], ['2027-06-01'], ['2027-07-01']]) {
      const refused = cal.takeElsewhere('stay-1', ['2027-03-20', ...nights], at);
      expect(refused.error?.type).toBe('NightsNotAvailable');
    }
    expect(cal.givesEveryNight(['2027-03-20'], at)).toBe(true);
  });

  it('frees the nights of a stay recorded by hand when it is cancelled, and only its own', () => {
    const cal = calendar();
    cal.takeElsewhere('stay-1', nightsOf('2027-04-01', '2027-04-03'), at);
    cal.takeElsewhere('stay-2', nightsOf('2027-04-03', '2027-04-05'), at);

    expect(cal.freeElsewhere('stay-1')).toBe(true);
    expect(cal.freeElsewhere('stay-1')).toBe(false);
    expect(cal.givesEveryNight(nightsOf('2027-04-01', '2027-04-03'), at)).toBe(true);
    expect(cal.givesEveryNight(['2027-04-03'], at)).toBe(false);
  });

  it('refuses a host block over a stay recorded by hand, as over a booked night', () => {
    const cal = calendar();
    cal.takeElsewhere('stay-1', ['2027-04-01'], at);

    const blocked = cal.block(host, NightRange.create({ from: '2027-04-01', to: '2027-04-02' }).data as NightRange, at);
    expect(blocked.error?.type).toBe('NightsAlreadyBooked');
  });

  it('keeps its nights booked elsewhere through storage', () => {
    const cal = calendar();
    cal.takeElsewhere('stay-1', ['2027-04-01'], at);

    const again = ListingCalendar.fromSnapshot(cal.toSnapshot());
    expect(again.givesEveryNight(['2027-04-01'], at)).toBe(false);
    expect(again.freeElsewhere('stay-1')).toBe(true);
  });

  it("refuses a confirmed stay that passes the city's cap because of the nights an outside event holds", () => {
    const cal = following(['e1', '2027-05-01', '2027-05-09']);

    expect(cal.elsewhereNightsIn('2027')).toBe(8);
    const refused = cal.take(new Id('b1'), nightsOf('2027-06-01', '2027-06-04'), { at, nightCap: 10 });
    expect(refused.error?.type).toBe('NightCapReached');
    expect(cal.take(new Id('b2'), nightsOf('2027-06-01', '2027-06-03'), { at, nightCap: 10 }).isSuccess()).toBe(true);
  });

  it("counts the nights of a stay recorded by hand in the city's cap, and refuses an acceptance that would pass it", () => {
    const cal = calendar();
    cal.take(new Id('r1'), nightsOf('2027-06-01', '2027-06-04'), {
      at,
      heldUntil: new Date('2027-03-05T00:00:00Z'),
    });
    cal.takeElsewhere('stay-1', nightsOf('2027-04-01', '2027-04-09'), at);

    expect(cal.keep(new Id('r1'), at, 10).error?.type).toBe('NightCapReached');
    expect(cal.keep(new Id('r1'), at, 11).isSuccess()).toBe(true);
    expect(cal.confirmedNightsIn('2027')).toBe(3);
    expect(cal.elsewhereNightsIn('2027')).toBe(8);
  });

  it('keeps counting a past night an outside event held once the event leaves its calendar: it was stayed', () => {
    const cal = following(['past', '2027-02-20', '2027-02-25'], ['future', '2027-04-01', '2027-04-03']);
    expect(cal.elsewhereNightsIn('2027')).toBe(7);

    cal.syncOutsideCalendar(A, ics(), at);

    // The five past nights were stayed; the two to come were cancelled elsewhere, and are free again.
    expect(cal.elsewhereNightsIn('2027')).toBe(5);
    expect(cal.givesEveryNight(nightsOf('2027-04-01', '2027-04-03'), at)).toBe(true);
  });

  it("reads the host's occupancy with the nights taken elsewhere apart from the ones booked here", () => {
    const cal = following(['e1', '2027-04-01', '2027-04-03']);
    cal.take(new Id('b1'), ['2027-04-05'], { at });
    cal.takeElsewhere('stay-1', ['2027-04-06'], at);
    cal.block(host, NightRange.create({ from: '2027-04-09', to: '2027-04-11' }).data as NightRange, at);

    expect(cal.hostOccupancy(nightsOf('2027-04-01', '2027-04-11'))).toEqual({ available: 8, booked: 1, elsewhere: 3 });
  });
});
