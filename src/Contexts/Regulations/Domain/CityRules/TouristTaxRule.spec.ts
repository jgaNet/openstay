import { CityRules } from './CityRules';
import { CityTouristTaxSetEvent } from './CityRulesEvents';
import { parseTouristTaxRule } from './TouristTaxRule';

const decision = { adminId: 'admin-1', at: '2026-06-01T10:00:00.000Z' };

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
  it('is set on a city with no rule yet, records CityTouristTaxSet, and replaces the rule it had', () => {
    const rules = CityRules.startOf('lisbon');
    const first = rules.setTouristTax({ kind: 'per-guest-night', amount: 300 }, decision);
    expect(first.isSuccess()).toBe(true);
    expect(rules.touristTax).toEqual({ kind: 'per-guest-night', amount: 300, childrenUnder: null });
    expect(rules.required).toBe(false);

    const second = rules.setTouristTax(
      { kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: 12 },
      decision,
    );
    expect(second.isSuccess()).toBe(true);
    expect(rules.touristTax).toEqual({ kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: 12 });

    const events = rules.pullDomainEvents();
    expect(events).toHaveLength(2);
    expect(events[0]).toBeInstanceOf(CityTouristTaxSetEvent);
    expect(events[1].payload).toEqual({
      city: 'lisbon',
      rule: { kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: 12 },
      adminId: 'admin-1',
      at: '2026-06-01T10:00:00.000Z',
    });
  });

  it('keeps the rule it had when the new one is refused', () => {
    const rules = CityRules.startOf('lisbon');
    rules.setTouristTax({ kind: 'per-guest-night', amount: 300 }, decision);
    const refused = rules.setTouristTax({ kind: 'percent', percent: 40, capPerGuestNight: 1 }, decision);

    expect(refused.isFailure()).toBe(true);
    expect(rules.touristTax).toEqual({ kind: 'per-guest-night', amount: 300, childrenUnder: null });
    expect(rules.pullDomainEvents()).toHaveLength(1);
  });
});
