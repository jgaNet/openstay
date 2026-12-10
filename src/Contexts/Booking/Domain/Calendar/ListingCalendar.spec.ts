import { Id } from '@Architecture/Domain';

import { ListingCalendar } from './ListingCalendar';
import { NightRange } from './NightRange';

const host = new Id('host-1');
const someoneElse = new Id('someone-else');

const range = (from: string, to: string) => NightRange.create({ from, to }).data as NightRange;

function calendar(): ListingCalendar {
  return ListingCalendar.create({ listingId: 'listing-1', hostId: host });
}

describe('ListingCalendar', () => {
  it('blocks the nights of a range and records that they were blocked', () => {
    const cal = calendar();

    expect(
      cal.block({ id: host, managesOrganisation: false }, range('2027-03-01', '2027-03-04'), new Date()).isSuccess(),
    ).toBe(true);

    expect(cal.availability(['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04'], new Date('2027-01-01'))).toEqual([
      { date: '2027-03-01', available: false, source: null },
      { date: '2027-03-02', available: false, source: null },
      { date: '2027-03-03', available: false, source: null },
      { date: '2027-03-04', available: true, source: null },
    ]);
    expect(cal.pullDomainEvents().map(event => event.name)).toEqual(['NightsBlockedEvent']);
  });

  it('frees the blocked nights of a range, and records it', () => {
    const cal = calendar();
    cal.block({ id: host, managesOrganisation: false }, range('2027-03-01', '2027-03-04'), new Date());
    cal.pullDomainEvents();

    expect(cal.unblock({ id: host, managesOrganisation: false }, range('2027-03-01', '2027-03-03')).isSuccess()).toBe(
      true,
    );

    expect(cal.givesEveryNight(['2027-03-01', '2027-03-02'], new Date())).toBe(true);
    expect(cal.givesEveryNight(['2027-03-03'], new Date())).toBe(false);
    expect(cal.pullDomainEvents().map(event => event.name)).toEqual(['NightsUnblockedEvent']);
  });

  it('changes nothing, and records nothing, when a blocked night is blocked again or a free one freed', () => {
    const cal = calendar();
    cal.block({ id: host, managesOrganisation: false }, range('2027-03-01', '2027-03-02'), new Date());
    cal.pullDomainEvents();

    expect(
      cal.block({ id: host, managesOrganisation: false }, range('2027-03-01', '2027-03-02'), new Date()).isSuccess(),
    ).toBe(true);
    expect(cal.unblock({ id: host, managesOrganisation: false }, range('2027-03-05', '2027-03-06')).isSuccess()).toBe(
      true,
    );

    expect(cal.givesEveryNight(['2027-03-01'], new Date())).toBe(false);
    expect(cal.pullDomainEvents()).toEqual([]);
  });

  it('refuses a block or a free by anyone but the host of the listing', () => {
    const cal = calendar();

    expect(
      cal
        .block({ id: someoneElse, managesOrganisation: false }, range('2027-03-01', '2027-03-02'), new Date())
        .isFailure(),
    ).toBe(true);
    expect(
      cal.unblock({ id: someoneElse, managesOrganisation: false }, range('2027-03-01', '2027-03-02')).isFailure(),
    ).toBe(true);
    expect(cal.givesEveryNight(['2027-03-01'], new Date())).toBe(true);
  });

  it('is rebuilt from storage with its nights, and records nothing', () => {
    const cal = calendar();
    cal.block({ id: host, managesOrganisation: false }, range('2027-03-01', '2027-03-03'), new Date());
    const snapshot = { ...cal.toSnapshot(), version: 1 };

    const rebuilt = ListingCalendar.fromSnapshot(snapshot);

    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.givesEveryNight(['2027-03-02'], new Date())).toBe(false);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });

  describe('taking the nights of a booking', () => {
    const booking = Id.generate();
    const stay = ['2027-03-01', '2027-03-02', '2027-03-03'];

    it('takes every night, records it, and gives them no more', () => {
      const cal = calendar();

      expect(cal.take(booking, stay, { at: new Date() }).isSuccess()).toBe(true);

      expect(cal.givesEveryNight(['2027-03-02'], new Date())).toBe(false);
      expect(cal.givesEveryNight(['2027-03-04'], new Date())).toBe(true);
      expect(cal.availability(['2027-03-03', '2027-03-04'], new Date()).map(night => night.available)).toEqual([
        false,
        true,
      ]);
      expect(cal.pullDomainEvents().map(event => event.constructor.name)).toEqual(['NightsTakenEvent']);
    });

    it('refuses the whole stay when one night is taken or blocked, and takes nothing', () => {
      const cal = calendar();
      cal.take(booking, stay, { at: new Date() });
      cal.pullDomainEvents();

      expect(cal.take(Id.generate(), ['2027-03-03', '2027-03-04'], { at: new Date() }).isFailure()).toBe(true);
      expect(cal.givesEveryNight(['2027-03-04'], new Date())).toBe(true);

      cal.block({ id: host, managesOrganisation: false }, range('2027-03-10', '2027-03-11'), new Date());
      expect(cal.take(Id.generate(), ['2027-03-09', '2027-03-10'], { at: new Date() }).isFailure()).toBe(true);
      expect(cal.pullDomainEvents().map(event => event.constructor.name)).toEqual(['NightsBlockedEvent']);
    });

    it('refuses the host a block over a booked night', () => {
      const cal = calendar();
      cal.take(booking, stay, { at: new Date() });

      expect(
        cal.block({ id: host, managesOrganisation: false }, range('2027-03-03', '2027-03-05'), new Date()).isFailure(),
      ).toBe(true);
      expect(
        cal.block({ id: host, managesOrganisation: false }, range('2027-03-04', '2027-03-05'), new Date()).isSuccess(),
      ).toBe(true);
    });

    it('is rebuilt with its booked nights', () => {
      const cal = calendar();
      cal.take(booking, stay, { at: new Date() });

      const rebuilt = ListingCalendar.fromSnapshot({ ...cal.toSnapshot(), version: 1 });

      expect(rebuilt.givesEveryNight(['2027-03-01'], new Date())).toBe(false);
      expect(rebuilt.toSnapshot().bookedNights).toHaveLength(3);
    });
  });
});
