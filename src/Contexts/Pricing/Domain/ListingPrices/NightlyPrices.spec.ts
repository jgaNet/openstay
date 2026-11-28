import { NightlyPrices } from './NightlyPrices';

const now = new Date('2027-03-10T12:00:00Z');
const nights = (...prices: [string, unknown][]) =>
  prices.map(([date, nightlyPrice]) => ({ date, nightlyPrice })) as { date: string; nightlyPrice: number }[];

describe('NightlyPrices: a change to many nights is all or nothing', () => {
  it('takes each night given, in date order', () => {
    const set = NightlyPrices.create(nights(['2027-03-12', 9000], ['2027-03-11', 8000]), now);
    expect(set.isSuccess()).toBe(true);
    expect(set.data!.nights).toEqual([
      { night: '2027-03-11', nightlyPrice: 8000 },
      { night: '2027-03-12', nightlyPrice: 9000 },
    ]);
  });

  it('takes today, and refuses the nights before it', () => {
    expect(NightlyPrices.create(nights(['2027-03-10', 8000]), now).isSuccess()).toBe(true);
    expect(NightlyPrices.create(nights(['2027-03-09', 8000]), now).error!.type).toBe('NightInThePast');
  });

  it('refuses a night given twice, whatever its prices', () => {
    expect(NightlyPrices.create(nights(['2027-03-11', 8000], ['2027-03-11', 8000]), now).error!.type).toBe(
      'NightPricedTwice',
    );
  });

  it('refuses a price below 100 cents, a whole-cent price only', () => {
    expect(NightlyPrices.create(nights(['2027-03-11', 99]), now).error!.type).toBe('InvalidSeasonalNightlyPrice');
    expect(NightlyPrices.create(nights(['2027-03-11', 100.5]), now).error!.type).toBe('InvalidSeasonalNightlyPrice');
    expect(NightlyPrices.create(nights(['2027-03-11', 100]), now).isSuccess()).toBe(true);
  });

  it('refuses a day that is not a day, and an empty change', () => {
    expect(NightlyPrices.create(nights(['2027-02-30', 8000]), now).error!.type).toBe('InvalidNight');
    expect(NightlyPrices.create([], now).error!.type).toBe('NoNightPriced');
  });

  it('takes up to 366 nights, and refuses more', () => {
    const many = Array.from({ length: 366 }, (_, i) => ({
      date: new Date(Date.UTC(2027, 2, 10) + i * 86400000).toISOString().slice(0, 10),
      nightlyPrice: 8000,
    }));
    expect(NightlyPrices.create(many, now).isSuccess()).toBe(true);
    expect(NightlyPrices.create([...many, { date: '2028-03-10', nightlyPrice: 8000 }], now).error!.type).toBe(
      'TooManyNightsPriced',
    );
  });
});
