import { NightSpan } from '@Contexts/Listings/Domain/Listing/NightSpan';
import { Season, nightlyPricesOf, withSeason, withoutNights } from '@Contexts/Listings/Domain/Listing/Season';

const season = (from: string, to: string, nightlyPrice: number): Season => {
  const result = Season.from({ from, to, nightlyPrice });
  if (result.isFailure()) throw new Error(`The season ${from} to ${to} should be allowed`);
  return result.data;
};

const span = (from: string, to: string): NightSpan => {
  const result = NightSpan.from({ from, to });
  if (result.isFailure()) throw new Error(`The range ${from} to ${to} should be allowed`);
  return result.data;
};

const shape = (seasons: readonly Season[]) => seasons.map(s => [s.from, s.to, s.nightlyPrice]);

describe('NightSpan', () => {
  it('is from a day up to the night before another, from 1 to 365 nights, on real days', () => {
    expect(NightSpan.from({ from: '2030-06-01', to: '2030-06-02' }).isFailure()).toBe(false);
    expect(NightSpan.from({ from: '2030-06-01', to: '2030-06-01' }).isFailure()).toBe(true);
    expect(NightSpan.from({ from: '2030-06-01', to: '2031-06-02' }).isFailure()).toBe(true);
    expect(NightSpan.from({ from: '2030-06-01', to: '2031-06-01' }).isFailure()).toBe(false);
    expect(NightSpan.from({ from: '2030-02-30', to: '2030-03-02' }).isFailure()).toBe(true);
  });

  it('lists its nights in date order, the last one the night before its end', () => {
    expect(span('2030-06-30', '2030-07-02').nights()).toEqual(['2030-06-30', '2030-07-01']);
  });
});

describe('Season', () => {
  it('is a whole number of cents, at least 100', () => {
    expect(Season.from({ from: '2030-06-01', to: '2030-06-02', nightlyPrice: 99 }).isFailure()).toBe(true);
    expect(Season.from({ from: '2030-06-01', to: '2030-06-02', nightlyPrice: 100.5 }).isFailure()).toBe(true);
    expect(Season.from({ from: '2030-06-01', to: '2030-06-02', nightlyPrice: 100 }).isFailure()).toBe(false);
  });
});

describe('withSeason', () => {
  it('a later season replaces an earlier one on the nights they share, and keeps the nights outside it', () => {
    const seasons = withSeason([season('2030-06-01', '2030-09-01', 10000)], season('2030-07-01', '2030-07-10', 20000));
    expect(shape(seasons)).toEqual([
      ['2030-06-01', '2030-07-01', 10000],
      ['2030-07-01', '2030-07-10', 20000],
      ['2030-07-10', '2030-09-01', 10000],
    ]);
  });

  it('a season covering an earlier one replaces it whole', () => {
    const seasons = withSeason([season('2030-06-01', '2030-06-05', 10000)], season('2030-05-30', '2030-06-10', 20000));
    expect(shape(seasons)).toEqual([['2030-05-30', '2030-06-10', 20000]]);
  });
});

describe('withoutNights', () => {
  it('clearing a range gives its nights back to the listing; the seasons keep the nights outside it', () => {
    const seasons = withoutNights([season('2030-06-01', '2030-09-01', 10000)], span('2030-07-01', '2030-08-01'));
    expect(shape(seasons)).toEqual([
      ['2030-06-01', '2030-07-01', 10000],
      ['2030-08-01', '2030-09-01', 10000],
    ]);
  });
});

describe('nightlyPricesOf', () => {
  it('prices each night by the season that covers it, and any other by the nightly price', () => {
    const prices = nightlyPricesOf(5000, [season('2030-06-02', '2030-06-04', 9000)], span('2030-06-01', '2030-06-05'));
    expect(prices).toEqual([
      { date: '2030-06-01', nightlyPrice: 5000 },
      { date: '2030-06-02', nightlyPrice: 9000 },
      { date: '2030-06-03', nightlyPrice: 9000 },
      { date: '2030-06-04', nightlyPrice: 5000 },
    ]);
  });
});
