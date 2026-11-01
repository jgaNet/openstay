import { NightSpan } from '@Contexts/Listings/Domain/Listing/NightSpan';
import { SeasonalPrices } from '@Contexts/Listings/Domain/Listing/SeasonalPrices';

const span = (from: string, to: string) => NightSpan.create({ from, to }).data as NightSpan;

describe('NightSpan', () => {
  it('lists the nights from the start up to the night before the end', () => {
    expect(span('2099-08-30', '2099-09-02').nights()).toEqual(['2099-08-30', '2099-08-31', '2099-09-01']);
  });

  it.each([
    [{ from: '2099-8-1', to: '2099-08-05' }, 'InvalidSeasonDate'],
    [{ from: '2099-08-05', to: '2099-08-05' }, 'NoNightInSeason'],
    [{ from: '2099-08-05', to: '2099-08-01' }, 'NoNightInSeason'],
    [{ from: '2099-01-01', to: '2100-01-02' }, 'TooManyNightsInSeason'],
  ])('refuses %j', (raw, type) => {
    expect(NightSpan.create(raw).error?.type).toBe(type);
  });

  it('takes 365 nights', () => {
    expect(NightSpan.create({ from: '2099-01-01', to: '2100-01-01' }).isSuccess()).toBe(true);
  });
});

describe('SeasonalPrices', () => {
  it('prices a night at its season, and at the nightly price outside every season', () => {
    const seasons = SeasonalPrices.none().set(span('2099-08-01', '2099-08-10'), 20000).data as SeasonalPrices;
    expect(seasons.priceOn('2099-08-01', 12000)).toBe(20000);
    expect(seasons.priceOn('2099-08-09', 12000)).toBe(20000);
    expect(seasons.priceOn('2099-08-10', 12000)).toBe(12000);
    expect(seasons.priceOn('2099-07-31', 12000)).toBe(12000);
  });

  it('lets a later season replace an earlier one on the nights they share only', () => {
    const first = SeasonalPrices.none().set(span('2099-08-01', '2099-08-10'), 20000).data as SeasonalPrices;
    const second = first.set(span('2099-08-04', '2099-08-06'), 30000).data as SeasonalPrices;
    expect(second.pricesOf(['2099-08-03', '2099-08-04', '2099-08-05', '2099-08-06'], 12000)).toEqual([
      { date: '2099-08-03', nightlyPrice: 20000 },
      { date: '2099-08-04', nightlyPrice: 30000 },
      { date: '2099-08-05', nightlyPrice: 30000 },
      { date: '2099-08-06', nightlyPrice: 20000 },
    ]);
  });

  it('gives cleared nights back to the nightly price', () => {
    const seasons = SeasonalPrices.none().set(span('2099-08-01', '2099-08-10'), 20000).data as SeasonalPrices;
    const cleared = seasons.clear(span('2099-08-03', '2099-08-05'));
    expect(
      cleared.pricesOf(['2099-08-02', '2099-08-03', '2099-08-04', '2099-08-05'], 12000).map(n => n.nightlyPrice),
    ).toEqual([20000, 12000, 12000, 20000]);
    expect(cleared.clear(span('2099-01-01', '2100-01-01')).details).toEqual([]);
  });

  it.each([99, 100.5, NaN])('refuses a price of %s', price => {
    expect(SeasonalPrices.none().set(span('2099-08-01', '2099-08-02'), price).error?.type).toBe('InvalidSeasonalPrice');
  });

  it('takes the least price, 100 cents', () => {
    expect(SeasonalPrices.none().set(span('2099-08-01', '2099-08-02'), 100).isSuccess()).toBe(true);
  });
});
