import { CityRegistrationRule } from './CityRegistrationRule';

const rule = (required: boolean, pattern: string | null) =>
  CityRegistrationRule.create({ required, pattern }).data as CityRegistrationRule;

describe('CityRegistrationRule (feature 79)', () => {
  it('accepts any number, or none, in a city with no rule', () => {
    expect(CityRegistrationRule.unset().accepts(null)).toBe(true);
    expect(CityRegistrationRule.unset().accepts('anything')).toBe(true);
    expect(rule(false, null).accepts(null)).toBe(true);
  });

  it('requires a number that matches the whole pattern, letters case included', () => {
    const lisbon = rule(true, '[A-Z]{2}\\d{3}');
    expect(lisbon.accepts('AL123')).toBe(true);
    expect(lisbon.accepts('al123')).toBe(false);
    expect(lisbon.accepts('AL1234')).toBe(false);
    expect(lisbon.accepts('xAL123')).toBe(false);
    expect(lisbon.accepts(null)).toBe(false);
  });

  it('refuses a rule that requires a number with no pattern, or with a pattern that is not a regular expression', () => {
    expect(CityRegistrationRule.create({ required: true, pattern: null }).isFailure()).toBe(true);
    expect(CityRegistrationRule.create({ required: true, pattern: '[A-' }).isFailure()).toBe(true);
    expect(CityRegistrationRule.create({ required: true, pattern: '' }).isFailure()).toBe(true);
    expect(CityRegistrationRule.create({ required: 'yes', pattern: 'x' }).isFailure()).toBe(true);
  });
});
