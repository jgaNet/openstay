import { CityTouristTax, CityTouristTaxRule, taxOf } from './CityTouristTax';

const percent = (overrides: Partial<Extract<CityTouristTaxRule, { kind: 'percent' }>> = {}): CityTouristTaxRule => ({
  kind: 'percent',
  percent: 5,
  capPerGuestNight: 250,
  childrenUnder: 12,
  ...overrides,
});

describe('taxOf', () => {
  it('takes the percent of a night per guest, children counted in the price, and taxes the guests who are not exempt', () => {
    // 12 000 ÷ 3 guests × 5 % = 200 per guest, under the cap; 2 taxable guests, 400 for the night.
    expect(taxOf(percent(), { guests: 3, children: 1, nightlyPrices: [12_000] })).toBe(400);
  });

  it('rounds the tax per guest down to the cent and applies the cap per guest and night', () => {
    // 1 001 × 7 % ÷ 2 guests = 35.035 → 35 per guest; 2 taxable guests → 70 for the night.
    expect(
      taxOf(percent({ percent: 7, capPerGuestNight: 500, childrenUnder: null }), {
        guests: 2,
        children: 0,
        nightlyPrices: [1_001],
      }),
    ).toBe(70);
    // 40 000 × 10 % ÷ 1 = 4 000 per guest, capped at 300.
    expect(
      taxOf(percent({ percent: 10, capPerGuestNight: 300 }), { guests: 1, children: 0, nightlyPrices: [40_000] }),
    ).toBe(300);
  });

  it('sums the nights, each with its own price, capped per guest and night', () => {
    // 10 000 × 5 % ÷ 2 = 250 per guest; 20 000 gives 500, capped at 250: 250 × 2 guests on each night.
    expect(taxOf(percent({ childrenUnder: null }), { guests: 2, children: 0, nightlyPrices: [10_000, 20_000] })).toBe(
      1_000,
    );
  });

  it('charges the amount per taxable guest and night, and exempts the children only where the city does', () => {
    const rule: CityTouristTaxRule = { kind: 'per-guest-night', amount: 200, childrenUnder: 16 };
    expect(taxOf(rule, { guests: 4, children: 2, nightlyPrices: [9_000, 9_000, 9_000] })).toBe(2 * 3 * 200);

    const nobodyExempt: CityTouristTaxRule = { kind: 'per-guest-night', amount: 200, childrenUnder: null };
    expect(taxOf(nobodyExempt, { guests: 4, children: 2, nightlyPrices: [9_000, 9_000, 9_000] })).toBe(4 * 3 * 200);
  });

  it('is zero for an amount of zero, and the service answers null for a city with no rule', async () => {
    expect(
      taxOf(
        { kind: 'per-guest-night', amount: 0, childrenUnder: null },
        { guests: 2, children: 0, nightlyPrices: [1] },
      ),
    ).toBe(0);

    const service = new CityTouristTax({ ruleOf: async () => null });
    expect(await service.of('porto', { guests: 2, children: 0, nightlyPrices: [10_000] })).toBeNull();
  });
});
