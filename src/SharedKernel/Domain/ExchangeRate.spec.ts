import { convertIndicatively, rateInMillionths } from './ExchangeRate';

describe('rateInMillionths', () => {
  it('reads a rate as the decimal it was written with, exactly, at most six decimals', () => {
    expect(rateInMillionths(0.85)).toBe(850_000);
    expect(rateInMillionths(1.176471)).toBe(1_176_471);
    expect(rateInMillionths(160)).toBe(160_000_000);
  });

  it('refuses a rate of 0 or less, a rate with more than six decimals, and one written with an exponent', () => {
    expect(rateInMillionths(0)).toBeNull();
    expect(rateInMillionths(-1)).toBeNull();
    expect(rateInMillionths(0.1234567)).toBeNull();
    expect(rateInMillionths(0.0000001)).toBeNull();
    expect(rateInMillionths(1e21)).toBeNull();
    expect(rateInMillionths(Number.NaN)).toBeNull();
  });
});

describe('convertIndicatively', () => {
  const rates = { GBP: 850_000, JPY: 160_000_000 };

  it('converts a total at the rates, rounded half up once to the minor unit, with the rate of the two currencies', () => {
    expect(convertIndicatively(12_345, 'EUR', 'GBP', rates)).toEqual({ amount: 10_493, rate: 0.85 });
  });

  it('converts euros into yen, which has no minor unit smaller than a yen', () => {
    expect(convertIndicatively(10_000, 'EUR', 'JPY', rates)).toEqual({ amount: 16_000, rate: 160 });
  });

  it('converts yen back into euro cents at the same rates', () => {
    expect(convertIndicatively(16_000, 'JPY', 'EUR', rates)).toEqual({ amount: 10_000, rate: 0.00625 });
  });

  it('rounds half up, and the rate to six decimals half up too', () => {
    expect(convertIndicatively(5, 'EUR', 'GBP', { GBP: 500_000 })).toEqual({ amount: 3, rate: 0.5 });
    expect(convertIndicatively(100, 'GBP', 'EUR', { GBP: 850_000 })).toEqual({ amount: 118, rate: 1.176471 });
  });

  it('answers nothing when the two currencies are the same, or when either has no rate', () => {
    expect(convertIndicatively(100, 'EUR', 'EUR', rates)).toBeNull();
    expect(convertIndicatively(100, 'EUR', 'CHF', rates)).toBeNull();
    expect(convertIndicatively(100, 'CHF', 'GBP', rates)).toBeNull();
  });
});
