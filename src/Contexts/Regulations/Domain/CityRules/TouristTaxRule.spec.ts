import { CityRules } from './CityRules';
import { CityTouristTaxSetEvent } from './CityRulesEvents';
import { parseTouristTaxRule } from './TouristTaxRule';

const decision = { today: '2026-06-01', adminId: 'admin-1', at: '2026-06-01T10:00:00.000Z' };

describe('parseTouristTaxRule', () => {
  it('takes a per-guest-night amount of 0 or more, and a percent of 1 to 10 with a cap', () => {
    const perNight = parseTouristTaxRule({ kind: 'per-guest-night', amount: 250, childrenUnder: 18 });
    expect(perNight.isSuccess()).toBe(true);
    if (perNight.isSuccess())
      expect(perNight.data).toEqual({ kind: 'per-guest-night', amount: 250, childrenUnder: 18 });

    const percent = parseTouristTaxRule({ kind: 'percent', percent: 10, capPerGuestNight: 0 });
    expect(percent.isSuccess()).toBe(true);
    if (percent.isSuccess())
      expect(percent.data).toEqual({ kind: 'percent', percent: 10, capPerGuestNight: 0, childrenUnder: null });
  });

  it.each([
    ['a negative amount', { kind: 'per-guest-night', amount: -1 }],
    ['an amount that is not whole', { kind: 'per-guest-night', amount: 1.5 }],
    ['a percent above 10', { kind: 'percent', percent: 11, capPerGuestNight: 100 }],
    ['a percent of 0', { kind: 'percent', percent: 0, capPerGuestNight: 100 }],
    ['a negative cap', { kind: 'percent', percent: 5, capPerGuestNight: -1 }],
    ['children under 19', { kind: 'per-guest-night', amount: 100, childrenUnder: 19 }],
    ['children under 0', { kind: 'per-guest-night', amount: 100, childrenUnder: 0 }],
    ['an unknown kind', { kind: 'flat', amount: 100 }],
  ])('refuses %s', (_, raw) => {
    const parsed = parseTouristTaxRule(raw);
    expect(parsed.isFailure()).toBe(true);
    if (parsed.isFailure()) expect(parsed.error.type).toBe('InvalidTouristTaxRule');
  });
});

describe('CityRules tourist tax', () => {
  it('is set on a city with no rule yet from today, records CityTouristTaxSet, and reads it back as dated', () => {
    const rules = CityRules.startOf('lisbon');
    const first = rules.setTouristTax({ kind: 'per-guest-night', amount: 300 }, decision);
    expect(first.isSuccess()).toBe(true);
    expect(rules.touristTaxes).toEqual([
      { kind: 'per-guest-night', amount: 300, childrenUnder: null, from: '2026-06-01' },
    ]);
    expect(rules.required).toBe(false);

    const events = rules.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(CityTouristTaxSetEvent);
    expect(events[0].payload).toEqual({
      city: 'lisbon',
      from: '2026-06-01',
      rule: { kind: 'per-guest-night', amount: 300, childrenUnder: null },
      adminId: 'admin-1',
      at: '2026-06-01T10:00:00.000Z',
    });
  });

  it('keeps several rules, each from its own day, in the order of those days', () => {
    const rules = CityRules.startOf('lisbon');
    rules.setTouristTax({ kind: 'per-guest-night', amount: 400, from: '2027-01-03' }, decision);
    rules.setTouristTax({ kind: 'per-guest-night', amount: 300, from: '2027-01-01' }, decision);

    expect(rules.touristTaxes.map(rule => [rule.from, rule.kind === 'per-guest-night' ? rule.amount : null])).toEqual([
      ['2027-01-01', 300],
      ['2027-01-03', 400],
    ]);
  });

  it('replaces the rule set from the same day and keeps the others', () => {
    const rules = CityRules.startOf('lisbon');
    rules.setTouristTax({ kind: 'per-guest-night', amount: 300, from: '2027-01-01' }, decision);
    rules.setTouristTax({ kind: 'per-guest-night', amount: 350, from: '2027-01-03' }, decision);
    const replaced = rules.setTouristTax(
      { kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: 12, from: '2027-01-01' },
      decision,
    );

    expect(replaced.isSuccess()).toBe(true);
    expect(rules.touristTaxes).toEqual([
      { kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: 12, from: '2027-01-01' },
      { kind: 'per-guest-night', amount: 350, childrenUnder: null, from: '2027-01-03' },
    ]);
  });

  it('refuses a day before today, a day that is not a day, and a rule that is not allowed, and keeps the rules it had', () => {
    const rules = CityRules.startOf('lisbon');
    rules.setTouristTax({ kind: 'per-guest-night', amount: 300 }, decision);

    const past = rules.setTouristTax({ kind: 'per-guest-night', amount: 1, from: '2026-05-31' }, decision);
    expect(past.isFailure() && past.error.type).toBe('TouristTaxFromInPast');
    const notADay = rules.setTouristTax({ kind: 'per-guest-night', amount: 1, from: '2027-02-30' }, decision);
    expect(notADay.isFailure() && notADay.error.type).toBe('InvalidTouristTaxFrom');
    const badRule = rules.setTouristTax({ kind: 'percent', percent: 40, capPerGuestNight: 1 }, decision);
    expect(badRule.isFailure() && badRule.error.type).toBe('InvalidTouristTaxRule');

    expect(rules.touristTaxes).toEqual([
      { kind: 'per-guest-night', amount: 300, childrenUnder: null, from: '2026-06-01' },
    ]);
    expect(rules.pullDomainEvents()).toHaveLength(1);
  });

  it('accepts today as the first day a rule taxes', () => {
    const rules = CityRules.startOf('lisbon');
    const set = rules.setTouristTax({ kind: 'per-guest-night', amount: 1, from: '2026-06-01' }, decision);
    expect(set.isSuccess()).toBe(true);
  });
});
