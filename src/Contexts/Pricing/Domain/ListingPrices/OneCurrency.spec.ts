import { shareOneCurrency } from './OneCurrency';
import { ListingsInSeveralCurrencies } from './PricingExceptions';

describe('shareOneCurrency', () => {
  it('takes listings of one currency', () => {
    expect(shareOneCurrency(['GBP', 'GBP']).isSuccess()).toBe(true);
  });

  it('refuses listings of two currencies', () => {
    expect(shareOneCurrency(['EUR', 'GBP']).error).toBeInstanceOf(ListingsInSeveralCurrencies);
  });
});
