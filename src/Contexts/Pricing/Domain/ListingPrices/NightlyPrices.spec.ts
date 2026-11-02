import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { nightlyPricesOf } from '@Contexts/Pricing/Domain/ListingPrices/NightlyPrices';

const TODAY = '2030-06-01';

describe('ListingPrices: the nightly prices of many nights', () => {
  it('records NightlyPricesSet with every night, in date order', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });

    const set = prices.setNightlyPrices(
      [
        { date: '2030-06-03', nightlyPrice: 12000 },
        { date: '2030-06-01', nightlyPrice: 10000 },
      ],
      TODAY,
    );

    expect(set.isFailure()).toBe(false);
    const events = prices.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0].payload).toEqual({
      listingId: 'listing-1',
      prices: [
        { date: '2030-06-01', nightlyPrice: 10000 },
        { date: '2030-06-03', nightlyPrice: 12000 },
      ],
    });
  });

  it('refuses every night when one is past, repeated or below the least price', () => {
    const prices = ListingPrices.create({ listingId: 'listing-1' });

    expect(prices.setNightlyPrices([{ date: '2030-05-31', nightlyPrice: 10000 }], TODAY).isFailure()).toBe(true);
    expect(
      prices
        .setNightlyPrices(
          [
            { date: '2030-06-02', nightlyPrice: 10000 },
            { date: '2030-06-02', nightlyPrice: 11000 },
          ],
          TODAY,
        )
        .isFailure(),
    ).toBe(true);
    expect(prices.setNightlyPrices([{ date: '2030-06-02', nightlyPrice: 99 }], TODAY).isFailure()).toBe(true);
    expect(prices.setNightlyPrices([{ date: '2030-06-02', nightlyPrice: 100.5 }], TODAY).isFailure()).toBe(true);
    expect(prices.pullDomainEvents()).toHaveLength(0);
  });

  it('judges the nights from today, which is a night that takes a price', () => {
    expect(nightlyPricesOf([{ date: TODAY, nightlyPrice: 100 }], TODAY).isFailure()).toBe(false);
    expect(nightlyPricesOf([{ date: '2030-02-30', nightlyPrice: 100 }], TODAY).isFailure()).toBe(true);
  });

  it('takes from 1 to 366 nights, and no more or none', () => {
    const night = (day: number) => ({
      date: new Date(Date.parse(`${TODAY}T00:00:00Z`) + day * 86_400_000).toISOString().slice(0, 10),
      nightlyPrice: 10000,
    });
    const year = Array.from({ length: 366 }, (_, day) => night(day));

    expect(nightlyPricesOf(year, TODAY).isFailure()).toBe(false);
    expect(nightlyPricesOf([...year, night(366)], TODAY).isFailure()).toBe(true);
    expect(nightlyPricesOf([], TODAY).isFailure()).toBe(true);
  });
});
