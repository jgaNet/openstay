import { Id } from '@Architecture/Domain';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { NightsNotAvailable } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import { QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { NightNotBookable, TooManyGuests } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { Hold } from './Hold';
import {
  HoldGroupRepeatsListing,
  HoldGroupSizeOutOfRange,
  HoldNotRunning,
  HoldNotTheTravellers,
  TooManyHolds,
} from './HoldExceptions';
import { HoldGroup } from './HoldGroup';
import { HoldingLimit } from './HoldingLimit';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';

const at = new Date('2027-03-01T10:00:00Z');
const traveller = new Id('traveller-1');
const stay = QuoteStay.create({ checkIn: '2027-03-02', checkOut: '2027-03-05', guests: 2 }).data as QuoteStay;
const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const listing: QuotedListing = {
  id: 'listing-1',
  hostId: 'host-1',
  status: 'published',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
  minNights: 1,
  maxNights: 30,
  touristTax: 0,
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: { checkInDays: days, checkOutDays: days },
} as QuotedListing;

const place = (overrides: Partial<Parameters<typeof Hold.place>[0]> = {}) =>
  Hold.place({ listing, traveller, stay, nightsFree: true, ttlSeconds: 900, at, ...overrides });

describe('A hold', () => {
  it('is placed for what a quote gives, runs for its time, and records that the nights are held', () => {
    const hold = place().data as Hold;
    expect(hold.expiresAt.toISOString()).toBe('2027-03-01T10:15:00.000Z');
    expect(hold.isRunning(at)).toBe(true);
    expect(hold.isRunning(hold.expiresAt)).toBe(false);
    expect(hold.pullDomainEvents().map(e => e.constructor.name)).toEqual(['NightsHeldEvent']);
  });

  it('is refused for what a quote refuses', () => {
    expect(place({ nightsFree: false }).error).toBeInstanceOf(NightNotBookable);
    const tooMany = QuoteStay.create({ checkIn: '2027-03-02', checkOut: '2027-03-05', guests: 3 }).data as QuoteStay;
    expect(place({ stay: tooMany }).error).toBeInstanceOf(TooManyGuests);
  });

  it('is released by its traveller only, once, and not past its time', () => {
    const hold = place().data as Hold;
    expect(hold.releaseBy(new Id('someone-else'), at).error).toBeInstanceOf(HoldNotTheTravellers);
    expect(hold.releaseBy(traveller, hold.expiresAt).error).toBeInstanceOf(HoldNotRunning);
    expect(hold.releaseBy(traveller, at).isSuccess()).toBe(true);
    expect(hold.releaseBy(traveller, at).error).toBeInstanceOf(HoldNotRunning);
    expect(hold.use(new Id('booking-1'), at).error).toBeInstanceOf(HoldNotRunning);
  });

  it('is used up by a booking sharing a night with it', () => {
    const hold = place().data as Hold;
    expect(hold.sharesANightWith(['2027-03-04', '2027-03-05'])).toBe(true);
    expect(hold.sharesANightWith(['2027-03-05'])).toBe(false);
    expect(hold.use(new Id('booking-1'), at).isSuccess()).toBe(true);
    expect(hold.isRunning(at)).toBe(false);
    expect(hold.pullDomainEvents().map(e => e.constructor.name)).toContain('HoldUsedEvent');
  });

  it('is rebuilt from its snapshot as it was, and refuses a snapshot storage could not have kept', () => {
    const hold = place().data as Hold;
    expect(Hold.fromSnapshot(hold.toSnapshot()).toSnapshot()).toEqual(hold.toSnapshot());
    expect(() => Hold.fromSnapshot({ ...hold.toSnapshot(), status: 'lost' as never })).toThrow();
  });
});

describe('The limit on holds', () => {
  const holdsRunning = (count: number) =>
    ({ countRunningStaysByTraveller: async () => count }) as unknown as IHoldRepository;

  it('places a third hold, and refuses a fourth', async () => {
    const args = { listing, traveller, stay, nightsFree: true, ttlSeconds: 900, at };
    expect((await new HoldingLimit(holdsRunning(2)).place(args)).isSuccess()).toBe(true);
    expect((await new HoldingLimit(holdsRunning(3)).place(args)).error).toBeInstanceOf(TooManyHolds);
  });

  it('admits another stay while fewer than three run, a group counted as one by the repository', async () => {
    expect((await new HoldingLimit(holdsRunning(2)).admitsAnotherStay(traveller, at)).isSuccess()).toBe(true);
    expect((await new HoldingLimit(holdsRunning(3)).admitsAnotherStay(traveller, at)).error).toBeInstanceOf(
      TooManyHolds,
    );
  });
});

describe('A group of holds (the group-holds storm)', () => {
  const group = (listingIds: string[]) => HoldGroup.create({ listingIds, ttlSeconds: 900, at });

  it('names one listing to ten, each once, and has its own id and one end', () => {
    const ten = group(Array.from({ length: 10 }, (_, index) => `listing-${index}`));
    expect(ten.isSuccess()).toBe(true);
    expect(ten.data!.expiresAt.toISOString()).toBe('2027-03-01T10:15:00.000Z');
    expect(ten.data!.id).not.toBe(group(['listing-1']).data!.id);
    expect(group([]).error).toBeInstanceOf(HoldGroupSizeOutOfRange);
    expect(group(Array.from({ length: 11 }, (_, index) => `listing-${index}`)).error).toBeInstanceOf(
      HoldGroupSizeOutOfRange,
    );
    expect(group(['listing-1', 'listing-2', 'listing-1']).error).toBeInstanceOf(HoldGroupRepeatsListing);
  });

  it('places each hold of it until its end, in it, refused as a hold on its own is, and recording NightsHeld', () => {
    const made = group(['listing-1']).data as HoldGroup;
    const args = { groupId: made.id, expiresAt: made.expiresAt, listing, traveller, stay, nightsFree: true, at };
    const hold = Hold.placeInGroup(args).data as Hold;
    expect(hold.groupId).toBe(made.id);
    expect(hold.expiresAt).toEqual(made.expiresAt);
    expect(hold.pullDomainEvents().map(e => e.constructor.name)).toEqual(['NightsHeldEvent']);
    expect(Hold.fromSnapshot(hold.toSnapshot()).groupId).toBe(made.id);
    expect(Hold.placeInGroup({ ...args, nightsFree: false }).error).toBeInstanceOf(NightNotBookable);
    expect(place().data!.groupId).toBeNull();
  });
});

describe('A calendar with a traveller hold', () => {
  it('takes the nights for everyone but the traveller it keeps them for', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1', hostId: new Id('host-1') });
    const nights = stay.nightList;
    const until = new Date(at.getTime() + 900_000);
    expect(calendar.take(new Id('hold-1'), nights, { heldUntil: until, heldFor: traveller, at }).isSuccess()).toBe(
      true,
    );

    expect(calendar.givesEveryNight(nights, at)).toBe(false);
    expect(calendar.givesEveryNight(nights, at, { for: new Id('someone-else') })).toBe(false);
    expect(calendar.givesEveryNight(nights, at, { for: traveller })).toBe(true);
    expect(calendar.take(new Id('booking-2'), nights, { at }).error).toBeInstanceOf(NightsNotAvailable);
    expect(calendar.givesEveryNight(nights, until)).toBe(true);

    const rebuilt = ListingCalendar.fromSnapshot(calendar.toSnapshot());
    expect(rebuilt.givesEveryNight(nights, at, { for: traveller })).toBe(true);
    expect(rebuilt.givesEveryNight(nights, at)).toBe(false);
  });
});
