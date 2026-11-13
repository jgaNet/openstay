import { CityRules } from './CityRules';
import { CityRegistrationSetEvent } from './CityRulesEvents';

const decision = {
  adminId: 'admin-1',
  at: '2026-05-01T10:00:00.000Z',
};

describe('CityRules', () => {
  it('is set with its pattern and records that the rule was set, with the city in lower case', () => {
    const set = CityRules.create({ city: '  Lisbon ', required: true, pattern: '[A-Z]{2}\\d{4}', ...decision });

    expect(set.isSuccess()).toBe(true);
    if (set.isFailure()) return;
    expect(set.data.toSnapshot()).toMatchObject({
      city: 'lisbon',
      required: true,
      pattern: '[A-Z]{2}\\d{4}',
      version: 0,
    });
    const events = set.data.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(CityRegistrationSetEvent);
    expect(events[0].payload).toEqual({
      city: 'lisbon',
      required: true,
      pattern: '[A-Z]{2}\\d{4}',
      adminId: 'admin-1',
      at: '2026-05-01T10:00:00.000Z',
    });
  });

  it('is refused when it requires a number and names no pattern', () => {
    const set = CityRules.create({ city: 'Porto', required: true, pattern: null, ...decision });

    expect(set.isFailure()).toBe(true);
    if (set.isSuccess()) return;
    expect(set.error.type).toBe('RegistrationPatternRequired');
  });

  it('is refused when its pattern is not a regular expression, or is empty', () => {
    for (const pattern of ['[A-Z', '(', '']) {
      const set = CityRules.create({ city: 'Porto', required: true, pattern, ...decision });
      expect(set.isFailure()).toBe(true);
      if (set.isSuccess()) return;
      expect(set.error.type).toBe('InvalidRegistrationPattern');
    }
  });

  it('is refused for a city with no name', () => {
    const set = CityRules.create({ city: '   ', required: false, pattern: null, ...decision });

    expect(set.isFailure()).toBe(true);
    if (set.isSuccess()) return;
    expect(set.error.type).toBe('InvalidCity');
  });

  it('lifts the rule with required false and no pattern', () => {
    const set = CityRules.create({ city: 'Porto', required: false, pattern: null, ...decision });

    expect(set.isSuccess()).toBe(true);
    if (set.isFailure()) return;
    expect(set.data.toSnapshot()).toMatchObject({ required: false, pattern: null });
  });

  it('replaces the rule a city has and records the new setting', () => {
    const set = CityRules.create({ city: 'Porto', required: true, pattern: '\\d+', ...decision });
    if (set.isFailure()) throw new Error('set');
    set.data.pullDomainEvents();

    const replaced = set.data.replace({
      required: true,
      pattern: '[0-9]{3}',
      adminId: 'admin-2',
      at: '2026-06-01T10:00:00.000Z',
    });

    expect(replaced.isSuccess()).toBe(true);
    expect(set.data.toSnapshot()).toMatchObject({ required: true, pattern: '[0-9]{3}' });
    const events = set.data.pullDomainEvents();
    expect(events.map(each => each.payload)).toEqual([
      { city: 'porto', required: true, pattern: '[0-9]{3}', adminId: 'admin-2', at: '2026-06-01T10:00:00.000Z' },
    ]);
  });

  it('is rebuilt from storage without recording anything', () => {
    const rules = CityRules.fromSnapshot({
      id: 'rule-1',
      version: 4,
      city: 'porto',
      required: false,
      pattern: '\\d+',
      touristTax: null,
    });

    expect(rules.version).toBe(4);
    expect(rules.toSnapshot()).toMatchObject({
      id: 'rule-1',
      version: 4,
      city: 'porto',
      required: false,
      pattern: '\\d+',
    });
    expect(rules.pullDomainEvents()).toEqual([]);
  });
});
