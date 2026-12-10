import { Id } from '@Architecture/Domain';

import { Discounts } from './Discounts';
import { ExtraGuestFee } from './ExtraGuestFee';
import { LastMinuteDiscount } from './LastMinuteDiscount';
import { ListingPrices } from './ListingPrices';
import { NightlyPrices } from './NightlyPrices';
import { NightRange } from './NightRange';
import { Season } from './SeasonalPrices';

const season = (from: string, to: string, nightlyPrice: number): Season =>
  Season.create({ from, to, nightlyPrice }).data as Season;
const range = (from: string, to: string): NightRange => NightRange.create({ from, to }).data as NightRange;
const fee = (fromGuests: number, perGuestPerNight: number): ExtraGuestFee =>
  ExtraGuestFee.create({ fromGuests, perGuestPerNight }).data as ExtraGuestFee;

const host = new Id('host-1');
const access = (by: Id, { managesOrganisation = false, archived = false, free = false } = {}) => ({
  hostId: host,
  by: { id: by, managesOrganisation },
  archived,
  free,
});

describe('ListingPrices', () => {
  it('is set by its host, and records that it was set', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });
    prices.pullDomainEvents();

    expect(prices.setSeasonalPrice(access(host), season('2027-08-01', '2027-08-03', 20000)).isSuccess()).toBe(true);
    expect(prices.seasonalPrices.priceOn('2027-08-02', 12000)).toBe(20000);
    expect(prices.pullDomainEvents().map(event => event.name)).toEqual(['SeasonalPriceSetEvent']);
  });

  it('is set by a manager of the organisation its listing is in, and by no one else', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });
    const someone = new Id('someone-else');

    expect(prices.setDiscounts(access(someone), Discounts.unset()).isFailure()).toBe(true);
    expect(
      prices
        .setDiscounts(
          access(someone, { managesOrganisation: true }),
          Discounts.create({ weeklyPercent: 10, monthlyPercent: 20 }).data as Discounts,
        )
        .isSuccess(),
    ).toBe(true);
  });

  it('is refused once its listing is archived, for the host too', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });

    expect(
      prices.setSeasonalPrice(access(host, { archived: true }), season('2027-08-01', '2027-08-03', 20000)).isFailure(),
    ).toBe(true);
    expect(
      prices.clearSeasonalPrices(access(host, { archived: true }), range('2027-08-01', '2027-08-03')).isFailure(),
    ).toBe(true);
    expect(prices.setExtraGuestFee(access(host, { archived: true }), fee(2, 1000)).isFailure()).toBe(true);
  });

  it('refuses every price while its listing is hosted for free, and clears a season all the same (the free-hosting storm)', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });
    const free = access(host, { free: true });

    expect(prices.setSeasonalPrice(free, season('2027-08-01', '2027-08-03', 20000)).error!.type).toBe('ListingIsFree');
    const nightly = NightlyPrices.create([{ date: '2027-03-12', nightlyPrice: 9000 }], new Date('2027-03-10T00:00:00Z'))
      .data as NightlyPrices;
    expect(prices.setNightlyPrices(free, nightly).error!.type).toBe('ListingIsFree');
    expect(prices.setExtraGuestFee(free, fee(2, 1000)).error!.type).toBe('ListingIsFree');
    expect(
      prices.setLastMinuteDiscount(
        free,
        LastMinuteDiscount.create({ withinDays: 5, percent: 20 }).data as LastMinuteDiscount,
      ).error!.type,
    ).toBe('ListingIsFree');
    expect(prices.clearSeasonalPrices(free, range('2027-08-01', '2027-08-03')).isSuccess()).toBe(true);
  });

  it('holds the extra guest fee once set, and none until then', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });
    expect(prices.extraGuests).toBeNull();

    expect(prices.setExtraGuestFee(access(host), fee(2, 1500)).isSuccess()).toBe(true);
    expect(prices.extraGuests?.fromGuests).toBe(2);
    expect(prices.extraGuests?.perGuestPerNight).toBe(1500);
  });

  it('is kept as a snapshot, and rebuilt from it', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });
    prices.setSeasonalPrice(access(host), season('2027-08-01', '2027-08-03', 20000));
    prices.setExtraGuestFee(access(host), fee(2, 1500));

    const rebuilt = ListingPrices.fromSnapshot({ ...prices.toSnapshot(), version: 1 });
    expect(rebuilt.seasonalPrices.nights).toEqual([
      { night: '2027-08-01', nightlyPrice: 20000 },
      { night: '2027-08-02', nightlyPrice: 20000 },
    ]);
    expect(rebuilt.extraGuests?.perGuestPerNight).toBe(1500);
  });
});

describe('ListingPrices: the last-minute discount', () => {
  const lastMinute = (withinDays: number, percent: number) =>
    LastMinuteDiscount.create({ withinDays, percent }).data as LastMinuteDiscount;

  it('is none until its host sets it, and then the host has set it and it is recorded', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });
    expect(prices.lastMinute).toBeNull();
    prices.pullDomainEvents();

    expect(prices.setLastMinuteDiscount(access(host), lastMinute(3, 15)).isSuccess()).toBe(true);
    expect(prices.lastMinute?.withinDays).toBe(3);
    expect(prices.lastMinute?.percent).toBe(15);
    expect(prices.pullDomainEvents().map(event => event.name)).toEqual(['LastMinuteDiscountSetEvent']);
  });

  it('is set by a manager of the organisation the listing is in, and by no one else', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });
    const manager = new Id('manager-1');

    expect(prices.setLastMinuteDiscount(access(manager), lastMinute(3, 15)).isFailure()).toBe(true);
    expect(
      prices.setLastMinuteDiscount(access(manager, { managesOrganisation: true }), lastMinute(3, 15)).isSuccess(),
    ).toBe(true);
  });

  it('is refused once the listing is archived, and keeps the discount it had', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });
    prices.setLastMinuteDiscount(access(host), lastMinute(3, 15));

    expect(prices.setLastMinuteDiscount(access(host, { archived: true }), lastMinute(5, 20)).isFailure()).toBe(true);
    expect(prices.lastMinute?.percent).toBe(15);
  });

  it('is stored as it was set, and a rebuilt copy keeps it', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });
    prices.setLastMinuteDiscount(access(host), lastMinute(3, 15));

    const rebuilt = ListingPrices.fromSnapshot({ ...prices.toSnapshot(), version: 1 });
    expect(rebuilt.toSnapshot().lastMinute).toEqual({ withinDays: 3, percent: 15 });
    expect(ListingPrices.create({ listingId: 'listing-2' }).toSnapshot().lastMinute).toBeNull();
  });
});

describe('ListingPrices: the nightly prices of many nights', () => {
  const nightly = (...prices: [string, number][]) =>
    NightlyPrices.create(
      prices.map(([date, nightlyPrice]) => ({ date, nightlyPrice })),
      new Date('2027-03-10T00:00:00Z'),
    ).data as NightlyPrices;

  it('sets each night given, replacing its price, and records it', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });
    prices.setSeasonalPrice(access(host), season('2027-03-11', '2027-03-13', 20000));
    prices.pullDomainEvents();

    expect(
      prices.setNightlyPrices(access(host), nightly(['2027-03-12', 15000], ['2027-03-20', 9000])).isSuccess(),
    ).toBe(true);
    expect(prices.seasonalPrices.priceOn('2027-03-11', 12000)).toBe(20000);
    expect(prices.seasonalPrices.priceOn('2027-03-12', 12000)).toBe(15000);
    expect(prices.seasonalPrices.priceOn('2027-03-20', 12000)).toBe(9000);
    expect(prices.seasonalPrices.priceOn('2027-03-21', 12000)).toBe(12000);
    expect(prices.pullDomainEvents().map(event => event.name)).toEqual(['NightlyPricesSetEvent']);
  });

  it('is set by the host or a manager of its organisation, and not once archived', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });
    const stranger = new Id('stranger');
    expect(prices.setNightlyPrices(access(stranger), nightly(['2027-03-12', 9000])).error!.type).toBe('NotYourListing');
    expect(
      prices
        .setNightlyPrices(access(stranger, { managesOrganisation: true }), nightly(['2027-03-12', 9000]))
        .isSuccess(),
    ).toBe(true);
    expect(prices.setNightlyPrices(access(host, { archived: true }), nightly(['2027-03-12', 9000])).error!.type).toBe(
      'ListingIsArchived',
    );
  });
});
