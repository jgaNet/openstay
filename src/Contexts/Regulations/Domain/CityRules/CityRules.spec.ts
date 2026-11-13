import { CityRules } from './CityRules';
import { CityNightCapSetEvent, CityRegistrationSetEvent } from './CityRulesEvents';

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
      touristTaxes: [],
      nightCap: null,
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

describe('CityRules night cap (feature 93, ADR 92)', () => {
  it('has no cap until one is set, and sets it as a whole number of nights from 1 to 365, recording the setting', () => {
    const rules = CityRules.startOf('lisbon');
    expect(rules.nightCap).toBeNull();

    const set = rules.setNightCap(10, decision);
    expect(set.isSuccess()).toBe(true);
    expect(rules.nightCap).toBe(10);
    const events = rules.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(CityNightCapSetEvent);
    expect(events[0].payload).toEqual({ city: 'lisbon', nights: 10, adminId: 'admin-1', at: decision.at });
  });

  it('replaces a cap already set, and lifts it with null', () => {
    const rules = CityRules.startOf('lisbon');
    rules.setNightCap(10, decision);
    rules.setNightCap(365, decision);
    expect(rules.nightCap).toBe(365);

    rules.setNightCap(null, decision);
    expect(rules.nightCap).toBeNull();
    expect(rules.pullDomainEvents().map(each => (each as CityNightCapSetEvent).payload.nights)).toEqual([
      10,
      365,
      null,
    ]);
  });

  it.each([0, -1, 366, 2.5, Number.NaN])('refuses the cap %p and keeps the one it had', nights => {
    const rules = CityRules.startOf('lisbon');
    rules.setNightCap(7, decision);
    rules.pullDomainEvents();

    const refused = rules.setNightCap(nights, decision);

    expect(refused.isFailure()).toBe(true);
    if (refused.isSuccess()) return;
    expect(refused.error.type).toBe('InvalidNightCap');
    expect(rules.nightCap).toBe(7);
    expect(rules.pullDomainEvents()).toEqual([]);
  });

  it('keeps the cap through storage, and sets nothing else when it is set', () => {
    const rules = CityRules.fromSnapshot({
      id: 'rule-2',
      version: 3,
      city: 'lisbon',
      required: false,
      pattern: null,
      touristTaxes: [],
      nightCap: 30,
    });

    expect(rules.nightCap).toBe(30);
    expect(rules.toSnapshot()).toMatchObject({ nightCap: 30, required: false, pattern: null });
    expect(rules.pullDomainEvents()).toEqual([]);
  });
});
