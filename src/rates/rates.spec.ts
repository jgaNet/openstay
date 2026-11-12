import { Refusal } from '../errors';
import {
  checkRate,
  checkRates,
  displayOfQuery,
  indicativeAmount,
  indicativeOf,
  indicativeRate,
  RateTable,
  ratesJson,
} from './rates';

/** The rates as the table keeps them: GBP 0.85, CHF 0.95 and JPY 160. */
const TABLE: RateTable = { GBP: 850_000n, CHF: 950_000n, JPY: 160_000_000n };

function refusedWith(work: () => unknown, status: number): void {
  let caught: unknown;
  try {
    work();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Refusal);
  expect((caught as Refusal).statusCode).toBe(status);
}

describe('a rate an administrator gives', () => {
  it('is a number above 0 with at most 6 decimals, kept in millionths', () => {
    expect(checkRate(0.85, 'GBP')).toBe(850_000n);
    expect(checkRate(160, 'JPY')).toBe(160_000_000n);
    expect(checkRate(0.000001, 'CHF')).toBe(1n);
    expect(checkRate(1.5, 'GBP')).toBe(1_500_000n);
  });

  it('is refused (422) when it is zero, negative, not a number, or has more than 6 decimals', () => {
    for (const value of [0, -0.5, '0.85', null, NaN, Infinity, 0.1234567, 0.0000001, 1e-7]) {
      refusedWith(() => checkRate(value, 'GBP'), 422);
    }
  });

  it('is refused (422) when it is too large to keep exactly', () => {
    expect(checkRate(9_007_199_254.74099, 'GBP')).toBe(9_007_199_254_740_990n);
    refusedWith(() => checkRate(9_007_199_254.740992, 'GBP'), 422);
    refusedWith(() => checkRate(9_007_199_255, 'GBP'), 422);
  });
});

describe('the rates an administrator sets', () => {
  it('has base EUR, and gives a rate for GBP, CHF and JPY, any of them left out', () => {
    expect(checkRates('EUR', { GBP: 0.85, CHF: 0.95, JPY: 160 })).toEqual(TABLE);
    expect(checkRates('EUR', { JPY: 160 })).toEqual({ JPY: 160_000_000n });
    expect(checkRates('EUR', {})).toEqual({});
  });

  it('is refused (422) for a base other than EUR, or a rate for another currency, or a currency in lower case', () => {
    refusedWith(() => checkRates('GBP', { JPY: 160 }), 422);
    refusedWith(() => checkRates('EUR', { EUR: 1 }), 422);
    refusedWith(() => checkRates('EUR', { USD: 1.1 }), 422);
    refusedWith(() => checkRates('EUR', { gbp: 0.85 }), 422);
  });
});

describe('the rates as they are answered', () => {
  it('is an empty object until set, and a number for each rate set otherwise', () => {
    expect(ratesJson({})).toEqual({});
    expect(ratesJson(TABLE)).toEqual({ CHF: 0.95, GBP: 0.85, JPY: 160 });
  });
});

describe('the rate of one currency in another', () => {
  it('is the display currency rate divided by the listing currency rate, rounded to 6 decimals', () => {
    expect(indicativeRate('EUR', 'GBP', TABLE)).toBe(0.85);
    expect(indicativeRate('GBP', 'EUR', TABLE)).toBe(1.176471);
    expect(indicativeRate('EUR', 'JPY', TABLE)).toBe(160);
    expect(indicativeRate('JPY', 'EUR', TABLE)).toBe(0.00625);
    expect(indicativeRate('GBP', 'JPY', TABLE)).toBe(188.235294);
  });

  it('rounds half up at the 6th decimal', () => {
    // 1 / 2 = 0.0000005 at 6 decimals is half a millionth: rounded up to 0.000001.
    expect(indicativeRate('GBP', 'JPY', { GBP: 2_000_000n, JPY: 1n })).toBe(0.000001);
    // The rate of JPY in GBP is 850,000 / 160,000,000 = 0.0053125, which is 5,312.5 millionths: rounded up.
    expect(indicativeRate('JPY', 'GBP', TABLE)).toBe(0.005313);
  });

  it('is absent when either currency has no rate', () => {
    expect(indicativeRate('EUR', 'GBP', {})).toBeUndefined();
    expect(indicativeRate('CHF', 'EUR', { GBP: 850_000n })).toBeUndefined();
  });
});

describe('an amount in another currency', () => {
  it('is converted at the rates, and rounded half up once, to the display currency minor unit', () => {
    // 12,345 euro cents is 123.45 euros, which is 104.9325 pounds: 10,493 pence.
    expect(indicativeAmount(12_345, 'EUR', 'GBP', TABLE)).toBe(10_493);
    // 10,000 euro cents is 100 euros, which is 16,000 yen at 160.
    expect(indicativeAmount(10_000, 'EUR', 'JPY', TABLE)).toBe(16_000);
    // 16,000 yen is 100 euros, which is 10,000 euro cents.
    expect(indicativeAmount(16_000, 'JPY', 'EUR', TABLE)).toBe(10_000);
    // 10,000 pence is 117.6470588 euros: 11,765 euro cents.
    expect(indicativeAmount(10_000, 'GBP', 'EUR', TABLE)).toBe(11_765);
  });

  it('rounds half up: 5 euro cents at GBP 0.5 is 2.5 pence, and 3 pence', () => {
    expect(indicativeAmount(5, 'EUR', 'GBP', { GBP: 500_000n })).toBe(3);
  });

  it('is absent when either currency has no rate', () => {
    expect(indicativeAmount(10_000, 'EUR', 'CHF', { GBP: 850_000n })).toBeUndefined();
    expect(indicativeAmount(10_000, 'CHF', 'EUR', { GBP: 850_000n })).toBeUndefined();
  });
});

describe('the indicative value of an amount', () => {
  it('is absent when no display is asked, when it is the amount currency, or when a rate is missing', () => {
    expect(indicativeOf('EUR', 12_000, undefined, TABLE)).toBeUndefined();
    expect(indicativeOf('GBP', 12_000, 'GBP', TABLE)).toBeUndefined();
    expect(indicativeOf('EUR', 12_000, 'CHF', { GBP: 850_000n })).toBeUndefined();
  });

  it('is the converted amount in the display currency, with the rate', () => {
    expect(indicativeOf('EUR', 12_000, 'GBP', TABLE)).toEqual({ currency: 'GBP', amount: 10_200, rate: 0.85 });
    expect(indicativeOf('JPY', 16_000, 'GBP', TABLE)).toEqual({ currency: 'GBP', amount: 8_500, rate: 0.005313 });
  });

  it('is a display currency only as one of the four, given once', () => {
    expect(displayOfQuery(undefined)).toBeUndefined();
    expect(displayOfQuery('JPY')).toBe('JPY');
    refusedWith(() => displayOfQuery('USD'), 400);
    refusedWith(() => displayOfQuery('gbp'), 400);
    refusedWith(() => displayOfQuery(''), 400);
    refusedWith(() => displayOfQuery(['GBP', 'JPY']), 400);
  });
});
