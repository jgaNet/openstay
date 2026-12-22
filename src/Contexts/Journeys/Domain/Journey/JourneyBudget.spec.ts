import { JourneyBudget } from './JourneyBudget';

const typeOf = (result: { error?: unknown }) => (result.error as { type?: string } | undefined)?.type;

describe('JourneyBudget', () => {
  it('keeps an amount in a currency, what it bounds unknown until the person said it, and whether the fees are included', () => {
    expect(JourneyBudget.create({ amount: 15000, currency: 'EUR' }).data?.value).toEqual({
      amount: 15000,
      currency: 'EUR',
      basis: null,
      feesIncluded: null,
    });
    expect(
      JourneyBudget.create({ amount: 90000, currency: 'GBP', basis: 'stay', feesIncluded: true }).data?.value,
    ).toEqual({ amount: 90000, currency: 'GBP', basis: 'stay', feesIncluded: true });
    expect(JourneyBudget.create({ amount: 12000, currency: 'EUR', basis: 'night' }).data?.value.basis).toBe('night');
  });

  it('refuses InvalidJourneyBudget an amount of zero, below, or in a fraction, and a basis that is not a night or the stay', () => {
    expect(typeOf(JourneyBudget.create({ amount: 0, currency: 'EUR' }))).toBe('InvalidJourneyBudget');
    expect(typeOf(JourneyBudget.create({ amount: -100, currency: 'EUR' }))).toBe('InvalidJourneyBudget');
    expect(typeOf(JourneyBudget.create({ amount: 99.5, currency: 'EUR' }))).toBe('InvalidJourneyBudget');
    expect(typeOf(JourneyBudget.create({ amount: 100, currency: 'EUR', basis: 'week' }))).toBe('InvalidJourneyBudget');
  });

  it('refuses InvalidCurrency a currency Akoste does not price in', () => {
    expect(typeOf(JourneyBudget.create({ amount: 100, currency: 'USD' }))).toBe('InvalidCurrency');
    expect(typeOf(JourneyBudget.create({ amount: 100, currency: 'eur' }))).toBe('InvalidCurrency');
  });

  it('is equal to the same budget, and to one whose basis differs not', () => {
    const budget = JourneyBudget.create({ amount: 100, currency: 'EUR' }).data!;
    expect(budget.equals(JourneyBudget.create({ amount: 100, currency: 'EUR', basis: null }).data!)).toBe(true);
    expect(budget.equals(JourneyBudget.create({ amount: 100, currency: 'EUR', basis: 'night' }).data!)).toBe(false);
  });
});
