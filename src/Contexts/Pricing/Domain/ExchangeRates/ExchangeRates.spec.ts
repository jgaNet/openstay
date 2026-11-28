import { ExchangeRates } from './ExchangeRates';
import { RatesSetEvent } from './ExchangeRatesEvents';
import { InvalidRate, RateForAnotherCurrency, RatesBaseNotEuro } from './ExchangeRatesExceptions';

const decision = { adminId: 'admin-1', at: '2026-05-01T10:00:00.000Z' };

describe('ExchangeRates', () => {
  it('is set with the rates given, in millionths, and records that they were set', () => {
    const set = ExchangeRates.establish({ base: 'EUR', rates: { GBP: 0.85, CHF: 0.95, JPY: 160 }, ...decision });

    expect(set.isSuccess()).toBe(true);
    if (set.isFailure()) return;
    expect(set.data.rates).toEqual({ GBP: 850_000, CHF: 950_000, JPY: 160_000_000 });
    expect(set.data.toSnapshot()).toMatchObject({ version: 0 });
    const events = set.data.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(RatesSetEvent);
    expect(events[0].payload).toEqual({
      rates: { GBP: 850_000, CHF: 950_000, JPY: 160_000_000 },
      adminId: 'admin-1',
      at: '2026-05-01T10:00:00.000Z',
    });
  });

  it('may leave any of the three currencies out, and a currency left out has no rate', () => {
    const set = ExchangeRates.establish({ base: 'EUR', rates: { GBP: 0.85 }, ...decision });
    expect(set.isSuccess() && set.data.rates).toEqual({ GBP: 850_000 });
  });

  it('replaces every rate when it is set again, and a currency left out loses its rate', () => {
    const set = ExchangeRates.establish({ base: 'EUR', rates: { GBP: 0.85, JPY: 160 }, ...decision });
    if (set.isFailure()) throw new Error('expected the rates to be set');
    set.data.pullDomainEvents();

    const replaced = set.data.revise({
      base: 'EUR',
      rates: { CHF: 0.95 },
      adminId: 'admin-2',
      at: '2026-05-02T10:00:00.000Z',
    });

    expect(replaced.isSuccess()).toBe(true);
    expect(set.data.rates).toEqual({ CHF: 950_000 });
    expect(set.data.pullDomainEvents()).toHaveLength(1);
  });

  it('refuses a base that is not the euro', () => {
    const set = ExchangeRates.establish({ base: 'GBP', rates: {}, ...decision });
    expect(set.isFailure() && set.error).toBeInstanceOf(RatesBaseNotEuro);
  });

  it('refuses a rate for another currency, the euro included', () => {
    const usd = ExchangeRates.establish({ base: 'EUR', rates: { USD: 1.1 }, ...decision });
    expect(usd.isFailure() && usd.error).toBeInstanceOf(RateForAnotherCurrency);
    const euro = ExchangeRates.establish({ base: 'EUR', rates: { EUR: 1 }, ...decision });
    expect(euro.isFailure() && euro.error).toBeInstanceOf(RateForAnotherCurrency);
  });

  it('refuses a rate that is not a number above 0 with at most six decimals, and changes nothing when it does', () => {
    for (const rate of [0, -0.5, 0.1234567, '0.85', null]) {
      const set = ExchangeRates.establish({ base: 'EUR', rates: { GBP: rate }, ...decision });
      expect(set.isFailure() && set.error).toBeInstanceOf(InvalidRate);
    }
  });

  it('is rebuilt from storage without recording anything', () => {
    const rebuilt = ExchangeRates.fromSnapshot({ id: 'abc', version: 3, rates: { GBP: 850_000 } });
    expect(rebuilt.toSnapshot()).toEqual({ id: 'abc', version: 3, rates: { GBP: 850_000 } });
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });
});
