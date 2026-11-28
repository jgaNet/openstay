import {
  CityTouristTax,
  CityTouristTaxRule,
  DatedCityTouristTaxRule,
  ruleOn,
  taxOf,
  taxOfNight,
} from './CityTouristTax';

const percent = (overrides: Partial<Extract<CityTouristTaxRule, { kind: 'percent' }>> = {}): CityTouristTaxRule => ({
  kind: 'percent',
  percent: 5,
  capPerGuestNight: 250,
  childrenUnder: 12,
  ...overrides,
});

/** A rule from a day, on every night of the stay from that day. */
const from = (day: string, rule: CityTouristTaxRule): DatedCityTouristTaxRule => ({ ...rule, from: day });

/** The nights of a stay that all cost the same, from the first day. */
const nightsFrom = (first: string, prices: number[]) =>
  prices.map((price, index) => ({
    date: new Date(Date.parse(`${first}T00:00:00Z`) + index * 86_400_000).toISOString().slice(0, 10),
    price,
  }));

describe('taxOfNight', () => {
  it('takes the percent of a night per guest, children counted in the price, and taxes the guests who are not exempt', () => {
    // 12 000 ÷ 3 guests × 5 % = 200 per guest, under the cap; 2 taxable guests, 400 for the night.
    expect(taxOfNight(percent(), { guests: 3, children: 1 }, 12_000)).toBe(400);
  });

  it('rounds the tax per guest down to the cent and applies the cap per guest and night', () => {
    // 1 001 × 7 % ÷ 2 guests = 35.035 → 35 per guest; 2 taxable guests → 70 for the night.
    expect(
      taxOfNight(
        percent({ percent: 7, capPerGuestNight: 500, childrenUnder: null }),
        { guests: 2, children: 0 },
        1_001,
      ),
    ).toBe(70);
    // 40 000 × 10 % ÷ 1 = 4 000 per guest, capped at 300.
    expect(taxOfNight(percent({ percent: 10, capPerGuestNight: 300 }), { guests: 1, children: 0 }, 40_000)).toBe(300);
  });

  it('charges the amount per taxable guest, and exempts the children only where the city does', () => {
    const rule: CityTouristTaxRule = { kind: 'per-guest-night', amount: 200, childrenUnder: 16 };
    expect(taxOfNight(rule, { guests: 4, children: 2 }, 9_000)).toBe(2 * 200);

    const nobodyExempt: CityTouristTaxRule = { kind: 'per-guest-night', amount: 200, childrenUnder: null };
    expect(taxOfNight(nobodyExempt, { guests: 4, children: 2 }, 9_000)).toBe(4 * 200);
  });
});

describe('ruleOn', () => {
  it('is the rule with the latest start on or before the day, and none before the first', () => {
    const rules = [
      from('2027-01-01', { kind: 'per-guest-night', amount: 300, childrenUnder: null }),
      from('2027-01-03', { kind: 'per-guest-night', amount: 400, childrenUnder: null }),
    ];
    expect(ruleOn(rules, '2026-12-31')).toBeNull();
    expect(ruleOn(rules, '2027-01-01')?.from).toBe('2027-01-01');
    expect(ruleOn(rules, '2027-01-02')?.from).toBe('2027-01-01');
    expect(ruleOn(rules, '2027-01-03')?.from).toBe('2027-01-03');
    expect(ruleOn([], '2027-01-03')).toBeNull();
  });
});

describe('taxOf', () => {
  it('taxes each night by the rule in force on it: a city at 300 from the 1st and 400 from the 3rd, two guests over three nights is 2 000', () => {
    const rules = [
      from('2027-01-01', { kind: 'per-guest-night', amount: 300, childrenUnder: null }),
      from('2027-01-03', { kind: 'per-guest-night', amount: 400, childrenUnder: null }),
    ];
    // 2 × 300 + 2 × 300 + 2 × 400
    expect(taxOf(rules, 0, { guests: 2, children: 0, nights: nightsFrom('2027-01-01', [9_000, 9_000, 9_000]) })).toBe(
      2_000,
    );
  });

  it('taxes a night no rule covers as the host declared it, nobody exempt, and no rule at all as the host figure every night', () => {
    const rules = [from('2027-01-02', { kind: 'per-guest-night', amount: 300, childrenUnder: 12 })];
    // Night 1 has no rule: 2 guests × host 150 = 300. Night 2: the child is exempt, so 1 taxable guest × 300 = 300.
    expect(taxOf(rules, 150, { guests: 2, children: 1, nights: nightsFrom('2027-01-01', [9_000, 9_000]) })).toBe(
      300 + 300,
    );
    expect(taxOf([], 150, { guests: 2, children: 1, nights: nightsFrom('2027-01-01', [9_000, 9_000]) })).toBe(
      2 * 2 * 150,
    );
  });

  it('takes a percent rule night by night, with its own price and cap', () => {
    const rules = [from('2027-01-01', percent({ childrenUnder: null, percent: 5, capPerGuestNight: 250 }))];
    // 10 000 × 5 % ÷ 2 = 250 per guest; 20 000 gives 500, capped at 250: 250 × 2 guests on each night.
    expect(taxOf(rules, 0, { guests: 2, children: 0, nights: nightsFrom('2027-01-01', [10_000, 20_000]) })).toBe(1_000);
  });

  it('is zero for an amount of zero', () => {
    expect(
      taxOf([from('2027-01-01', { kind: 'per-guest-night', amount: 0, childrenUnder: null })], 0, {
        guests: 2,
        children: 0,
        nights: nightsFrom('2027-01-01', [1]),
      }),
    ).toBe(0);
  });
});

describe('CityTouristTax', () => {
  it('reads the rules of the city through its port and taxes the stay with them', async () => {
    const service = new CityTouristTax({
      rulesOf: async () => [from('2027-01-01', { kind: 'per-guest-night', amount: 200, childrenUnder: null })],
    });
    expect(await service.of('porto', 0, { guests: 2, children: 0, nights: nightsFrom('2027-01-01', [10_000]) })).toBe(
      400,
    );
  });

  it('taxes at the host figure when the port answers no rule', async () => {
    const service = new CityTouristTax({ rulesOf: async () => [] });
    expect(
      await service.of('porto', 100, { guests: 2, children: 0, nights: nightsFrom('2027-01-01', [10_000, 10_000]) }),
    ).toBe(400);
  });
});
