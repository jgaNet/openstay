import { Id } from '@Architecture/Domain';

import { Listing } from './Listing';
import { ListingDescription } from './ListingDescription';
import { NightRange } from './NightRange';
import { Season, SeasonalPrices } from './SeasonalPrices';

const range = (from: string, to: string): NightRange => NightRange.create({ from, to }).data as NightRange;
const season = (from: string, to: string, nightlyPrice: number): Season =>
  Season.create({ from, to, nightlyPrice }).data as Season;

describe('Season', () => {
  it('is a range of 1 to 365 nights, from a day to the day it ends, at a whole price of at least 100 cents', () => {
    expect(Season.create({ from: '2027-08-01', to: '2027-08-02', nightlyPrice: 100 }).isSuccess()).toBe(true);
    expect(Season.create({ from: '2027-08-02', to: '2027-08-01', nightlyPrice: 100 }).isFailure()).toBe(true);
    expect(Season.create({ from: '2027-08-01', to: '2027-08-01', nightlyPrice: 100 }).isFailure()).toBe(true);
    expect(Season.create({ from: '2027-02-30', to: '2027-03-02', nightlyPrice: 100 }).isFailure()).toBe(true);
    expect(Season.create({ from: '2027-01-01', to: '2028-01-02', nightlyPrice: 100 }).isFailure()).toBe(true);
    expect(Season.create({ from: '2027-08-01', to: '2027-08-02', nightlyPrice: 99 }).isFailure()).toBe(true);
    expect(Season.create({ from: '2027-08-01', to: '2027-08-02', nightlyPrice: 120.5 }).isFailure()).toBe(true);
  });
});

describe('SeasonalPrices', () => {
  it('prices no night until a host sets one, so each night is the nightly price', () => {
    expect(SeasonalPrices.unset().priceOn('2027-08-01', 12000)).toBe(12000);
  });

  it('gives each night of a season its price, and the nights outside it the nightly price', () => {
    const prices = SeasonalPrices.unset().set(season('2027-08-01', '2027-08-04', 20000));

    expect(prices.pricesOf(['2027-07-31', '2027-08-01', '2027-08-02', '2027-08-03', '2027-08-04'], 12000)).toEqual([
      { date: '2027-07-31', nightlyPrice: 12000 },
      { date: '2027-08-01', nightlyPrice: 20000 },
      { date: '2027-08-02', nightlyPrice: 20000 },
      { date: '2027-08-03', nightlyPrice: 20000 },
      { date: '2027-08-04', nightlyPrice: 12000 },
    ]);
  });

  it('is replaced by a later season on the nights they share, and keeps the nights only the earlier one priced', () => {
    const prices = SeasonalPrices.unset()
      .set(season('2027-08-01', '2027-08-06', 20000))
      .set(season('2027-08-04', '2027-08-08', 30000));

    expect(prices.nights).toEqual([
      { night: '2027-08-01', nightlyPrice: 20000 },
      { night: '2027-08-02', nightlyPrice: 20000 },
      { night: '2027-08-03', nightlyPrice: 20000 },
      { night: '2027-08-04', nightlyPrice: 30000 },
      { night: '2027-08-05', nightlyPrice: 30000 },
      { night: '2027-08-06', nightlyPrice: 30000 },
      { night: '2027-08-07', nightlyPrice: 30000 },
    ]);
  });

  it('gives a cleared range back to the nightly price, and leaves the other nights priced', () => {
    const prices = SeasonalPrices.unset()
      .set(season('2027-08-01', '2027-08-06', 20000))
      .clear(range('2027-08-02', '2027-08-04'));

    expect(prices.nights.map(each => each.night)).toEqual(['2027-08-01', '2027-08-04', '2027-08-05']);
    expect(prices.priceOn('2027-08-02', 12000)).toBe(12000);
    expect(prices.priceOn('2027-08-04', 12000)).toBe(20000);
  });

  it('is equal to another with the same nights and prices', () => {
    const a = SeasonalPrices.unset().set(season('2027-08-01', '2027-08-03', 20000));
    const b = SeasonalPrices.fromNights([
      { night: '2027-08-01', nightlyPrice: 20000 },
      { night: '2027-08-02', nightlyPrice: 20000 },
    ]);
    expect(a.equals(b)).toBe(true);
    expect(a.equals(SeasonalPrices.unset())).toBe(false);
  });

  it('rebuilt from storage, refuses a night that is not a day or a price below the floor', () => {
    expect(() => SeasonalPrices.fromNights([{ night: 'not-a-day', nightlyPrice: 20000 }])).toThrow();
    expect(() => SeasonalPrices.fromNights([{ night: '2027-08-01', nightlyPrice: 50 }])).toThrow();
  });
});

describe('Listing seasonal prices', () => {
  const host = new Id('host-1');
  const description = ListingDescription.create({
    title: 'A flat by the harbour',
    city: 'Lisbon',
    capacity: 4,
    nightlyPrice: 12000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  }).data as ListingDescription;

  it('is set by its host, and records that it was set', () => {
    const listing = Listing.create({ hostId: host, description });
    listing.pullDomainEvents();

    expect(
      listing
        .setSeasonalPrice({ id: host, managesOrganisation: false }, season('2027-08-01', '2027-08-03', 20000))
        .isSuccess(),
    ).toBe(true);
    expect(listing.seasonalPrices.priceOn('2027-08-02', 12000)).toBe(20000);
    expect(listing.pullDomainEvents().map(event => event.name)).toEqual(['SeasonalPriceSetEvent']);
  });

  it('is refused for anyone but its host, and once it is archived', () => {
    const listing = Listing.create({ hostId: host, description });
    expect(
      listing
        .setSeasonalPrice(
          { id: new Id('someone-else'), managesOrganisation: false },
          season('2027-08-01', '2027-08-03', 20000),
        )
        .isFailure(),
    ).toBe(true);
    expect(
      listing
        .clearSeasonalPrices(
          { id: new Id('someone-else'), managesOrganisation: false },
          range('2027-08-01', '2027-08-03'),
        )
        .isFailure(),
    ).toBe(true);

    listing.archive({ id: host, managesOrganisation: false });
    expect(
      listing
        .setSeasonalPrice({ id: host, managesOrganisation: false }, season('2027-08-01', '2027-08-03', 20000))
        .isFailure(),
    ).toBe(true);
    expect(
      listing
        .clearSeasonalPrices({ id: host, managesOrganisation: false }, range('2027-08-01', '2027-08-03'))
        .isFailure(),
    ).toBe(true);
  });

  it('is kept as a snapshot, and rebuilt from it', () => {
    const listing = Listing.create({ hostId: host, description });
    listing.setSeasonalPrice({ id: host, managesOrganisation: false }, season('2027-08-01', '2027-08-03', 20000));

    const rebuilt = Listing.fromSnapshot(listing.toSnapshot());
    expect(rebuilt.seasonalPrices.nights).toEqual([
      { night: '2027-08-01', nightlyPrice: 20000 },
      { night: '2027-08-02', nightlyPrice: 20000 },
    ]);
  });
});
