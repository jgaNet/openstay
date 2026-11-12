import { Refusal } from '../errors';
import {
  checkCityTouristTaxRule,
  checkRuleFrom,
  DatedCityTouristTaxRule,
  ruleOn,
  touristTaxOf,
} from './city-tourist-tax';

const PER_NIGHT = { kind: 'per-guest-night', amount: 300, childrenUnder: null } as const;
const PERCENT = { kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: null } as const;

describe('touristTaxOf: with no city rule, the listing figure per guest and night', () => {
  it('is the guests times the nights times the listing figure, and children change nothing', () => {
    expect(touristTaxOf(undefined, 200, 3, 0, [12000, 12000])).toBe(3 * 2 * 200);
    expect(touristTaxOf(undefined, 200, 3, 1, [12000, 12000])).toBe(3 * 2 * 200);
  });

  it('is zero when the host declared none', () => {
    expect(touristTaxOf(undefined, 0, 2, 0, [12000])).toBe(0);
  });
});

describe('touristTaxOf: per-guest-night', () => {
  it('charges the taxable guests times the nights times the amount', () => {
    expect(touristTaxOf(PER_NIGHT, 999, 2, 0, [12000, 12000, 12000])).toBe(2 * 3 * 300);
  });

  it('leaves out the children younger than the age the city exempts', () => {
    const rule = { ...PER_NIGHT, childrenUnder: 12 } as const;
    expect(touristTaxOf(rule, 999, 2, 1, [12000, 12000, 12000])).toBe(1 * 3 * 300);
  });

  it('exempts nobody when the rule has no age, whatever the children given', () => {
    expect(touristTaxOf(PER_NIGHT, 999, 2, 2, [12000])).toBe(2 * 1 * 300);
  });

  it('is zero when every guest is a child', () => {
    const rule = { ...PER_NIGHT, childrenUnder: 12 } as const;
    expect(touristTaxOf(rule, 999, 2, 2, [12000])).toBe(0);
  });

  it('is zero for an amount of zero', () => {
    expect(touristTaxOf({ ...PER_NIGHT, amount: 0 }, 999, 2, 0, [12000])).toBe(0);
  });
});

describe('touristTaxOf: percent', () => {
  it('is the example of the request: 12 000 a night, 3 guests of whom 1 child, 5 %, a cap of 250 gives 400', () => {
    const rule = { kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: 12 } as const;
    // 12 000 ÷ 3 × 5 % = 200 per guest, under the cap; 2 taxable guests.
    expect(touristTaxOf(rule, 999, 3, 1, [12000])).toBe(400);
  });

  it('divides the price by all the guests, children included, before the percent', () => {
    // Without an exemption every one of the 3 guests pays 200.
    expect(touristTaxOf(PERCENT, 999, 3, 1, [12000])).toBe(3 * 200);
  });

  it('caps the tax per guest and night', () => {
    const rule = { kind: 'percent', percent: 10, capPerGuestNight: 500, childrenUnder: null } as const;
    // 12 000 ÷ 2 × 10 % = 600 per guest, capped at 500.
    expect(touristTaxOf(rule, 999, 2, 0, [12000])).toBe(2 * 500);
  });

  it('rounds the tax per guest down to the cent', () => {
    const rule = { kind: 'percent', percent: 5, capPerGuestNight: 10_000, childrenUnder: null } as const;
    // 1 001 ÷ 3 × 5 % = 16.68…, so 16 per guest.
    expect(touristTaxOf(rule, 999, 3, 0, [1001])).toBe(3 * 16);
  });

  it('sums the nights, each at its own price', () => {
    const rule = { kind: 'percent', percent: 5, capPerGuestNight: 10_000, childrenUnder: null } as const;
    // Night one: 12 000 ÷ 2 × 5 % = 300 per guest. Night two: 20 000 ÷ 2 × 5 % = 500 per guest.
    expect(touristTaxOf(rule, 999, 2, 0, [12000, 20000])).toBe(2 * 300 + 2 * 500);
  });

  it('is zero when every guest is a child', () => {
    const rule = { kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: 12 } as const;
    expect(touristTaxOf(rule, 999, 2, 2, [12000])).toBe(0);
  });
});

describe('checkCityTouristTaxRule', () => {
  it('keeps a per-guest-night rule, with no exemption when childrenUnder is left out', () => {
    expect(checkCityTouristTaxRule({ kind: 'per-guest-night', amount: 0 })).toEqual({
      kind: 'per-guest-night',
      amount: 0,
      childrenUnder: null,
    });
  });

  it('keeps a percent rule with its age, and null for an age given as null', () => {
    expect(checkCityTouristTaxRule({ kind: 'percent', percent: 1, capPerGuestNight: 0, childrenUnder: 18 })).toEqual({
      kind: 'percent',
      percent: 1,
      capPerGuestNight: 0,
      childrenUnder: 18,
    });
    expect(
      checkCityTouristTaxRule({ kind: 'percent', percent: 10, capPerGuestNight: 250, childrenUnder: null }),
    ).toMatchObject({ childrenUnder: null });
  });

  it.each([
    ['an unknown kind', { kind: 'flat', amount: 100 }],
    ['a per-guest-night amount that is negative', { kind: 'per-guest-night', amount: -1 }],
    ['a per-guest-night amount that is missing', { kind: 'per-guest-night' }],
    ['a per-guest-night amount that is not whole', { kind: 'per-guest-night', amount: 1.5 }],
    ['a per-guest-night rule with a percent', { kind: 'per-guest-night', amount: 100, percent: 5 }],
    ['a per-guest-night rule with a cap', { kind: 'per-guest-night', amount: 100, capPerGuestNight: 5 }],
    ['a percent of 0', { kind: 'percent', percent: 0, capPerGuestNight: 100 }],
    ['a percent of 11', { kind: 'percent', percent: 11, capPerGuestNight: 100 }],
    ['a percent that is missing', { kind: 'percent', capPerGuestNight: 100 }],
    ['a cap that is missing', { kind: 'percent', percent: 5 }],
    ['a negative cap', { kind: 'percent', percent: 5, capPerGuestNight: -1 }],
    ['a percent rule with an amount', { kind: 'percent', percent: 5, capPerGuestNight: 100, amount: 100 }],
    ['an age of 0', { kind: 'per-guest-night', amount: 100, childrenUnder: 0 }],
    ['an age of 19', { kind: 'per-guest-night', amount: 100, childrenUnder: 19 }],
    ['an age that is not whole', { kind: 'per-guest-night', amount: 100, childrenUnder: 12.5 }],
  ])('refuses %s (422)', (_, input) => {
    let thrown: unknown;
    try {
      checkCityTouristTaxRule(input);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Refusal);
    expect((thrown as Refusal).statusCode).toBe(422);
  });
});

describe('checkRuleFrom: the date a rule applies from (request 92)', () => {
  it('is today when no date is given', () => {
    expect(checkRuleFrom(undefined, '2027-01-01')).toBe('2027-01-01');
  });

  it('keeps a date today or later', () => {
    expect(checkRuleFrom('2027-01-01', '2027-01-01')).toBe('2027-01-01');
    expect(checkRuleFrom('2027-12-31', '2027-01-01')).toBe('2027-12-31');
  });

  it.each([
    ['a date before today', '2026-12-31'],
    ['a date that is not a day of the calendar', '2027-02-30'],
    ['a date that is not YYYY-MM-DD', '2027-1-5'],
    ['a date with a time', '2027-01-05T00:00:00Z'],
    ['words', 'tomorrow'],
  ])('refuses %s (422)', (_, from) => {
    let thrown: unknown;
    try {
      checkRuleFrom(from, '2027-01-01');
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Refusal);
    expect((thrown as Refusal).statusCode).toBe(422);
  });
});

describe('ruleOn: the rule that taxes a night (request 92)', () => {
  const EARLY: DatedCityTouristTaxRule = { from: '2027-01-01', rule: { ...PER_NIGHT, amount: 300 } };
  const LATE: DatedCityTouristTaxRule = { from: '2027-01-03', rule: { ...PERCENT } };

  it('is none when the city has no rule', () => {
    expect(ruleOn([], '2027-01-01')).toBeUndefined();
  });

  it('is none for a night before every rule, which is taxed as the host declared it', () => {
    expect(ruleOn([EARLY, LATE], '2026-12-31')).toBeUndefined();
  });

  it('is the rule with the latest from on or before the night, the night of a from included', () => {
    expect(ruleOn([EARLY, LATE], '2027-01-01')).toEqual(EARLY.rule);
    expect(ruleOn([EARLY, LATE], '2027-01-02')).toEqual(EARLY.rule);
    expect(ruleOn([EARLY, LATE], '2027-01-03')).toEqual(LATE.rule);
    expect(ruleOn([EARLY, LATE], '2030-06-01')).toEqual(LATE.rule);
  });

  it('does not depend on the order the rules are given in', () => {
    expect(ruleOn([LATE, EARLY], '2027-01-02')).toEqual(EARLY.rule);
    expect(ruleOn([LATE, EARLY], '2027-01-03')).toEqual(LATE.rule);
  });
});
