import { Currency, InvalidCurrency, Money } from '@SharedKernel/Domain/Money';

describe('Currency', () => {
  it.each(['EUR', 'GBP', 'CHF', 'JPY'])('accepts %s', code => {
    expect(Currency.create(code).data?.code).toBe(code);
  });

  it.each(['USD', 'eur', '', null, 3])('refuses %p', raw => {
    expect(Currency.create(raw).error).toBeInstanceOf(InvalidCurrency);
  });

  it('is the euro by default', () => {
    expect(Currency.default().code).toBe('EUR');
  });
});

describe('Money', () => {
  it('adds amounts of one currency', () => {
    expect(Money.of(100, 'JPY').plus(Money.of(1, 'JPY')).equals(Money.of(101, 'JPY'))).toBe(true);
  });

  it('never adds two currencies', () => {
    expect(() => Money.of(100, 'EUR').plus(Money.of(1, 'GBP'))).toThrow();
  });

  it('is an integer in a minor unit', () => {
    expect(() => Money.of(1.5, 'EUR')).toThrow();
  });
});
