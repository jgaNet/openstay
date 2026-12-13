import { PassThroughCountries } from './PassThroughCountries';
import { PassThroughCountriesSetEvent } from './PassThroughCountriesEvents';

const decision = { adminId: 'admin-1', at: '2026-05-01T10:00:00.000Z' };

describe('PassThroughCountries', () => {
  it('is set in alphabetical order, each country once, and records that it was set', () => {
    const set = PassThroughCountries.establish({ countries: ['FR', 'DE', 'FR', 'AT'], ...decision });

    expect(set.isSuccess()).toBe(true);
    if (set.isFailure()) return;
    expect(set.data.countries).toEqual(['AT', 'DE', 'FR']);
    expect(set.data.toSnapshot()).toMatchObject({ countries: ['AT', 'DE', 'FR'], version: 0 });
    const events = set.data.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(PassThroughCountriesSetEvent);
    expect(events[0].payload).toEqual({ countries: ['AT', 'DE', 'FR'], adminId: 'admin-1', at: decision.at });
  });

  it('is refused a country Port Ouvert does not list, or one in lower case', () => {
    for (const countries of [['XX'], ['fr'], ['FR', 'ZZ'], [1], 'FR']) {
      const set = PassThroughCountries.establish({ countries, ...decision });
      expect(set.isFailure()).toBe(true);
      if (set.isSuccess()) return;
      expect(set.error.type).toBe('InvalidPassThroughCountry');
    }
  });

  it('may be set empty', () => {
    const set = PassThroughCountries.establish({ countries: [], ...decision });

    expect(set.isSuccess()).toBe(true);
    if (set.isFailure()) return;
    expect(set.data.countries).toEqual([]);
  });

  it('replaces the list and records the new setting', () => {
    const set = PassThroughCountries.establish({ countries: ['FR'], ...decision });
    if (set.isFailure()) throw new Error('set');
    set.data.pullDomainEvents();

    const revised = set.data.revise({ countries: ['US', 'DE'], adminId: 'admin-2', at: '2026-06-01T10:00:00.000Z' });

    expect(revised.isSuccess()).toBe(true);
    expect(set.data.countries).toEqual(['DE', 'US']);
    expect(set.data.pullDomainEvents().map(each => each.payload)).toEqual([
      { countries: ['DE', 'US'], adminId: 'admin-2', at: '2026-06-01T10:00:00.000Z' },
    ]);
  });

  it('keeps its list when a revision is refused', () => {
    const set = PassThroughCountries.establish({ countries: ['FR'], ...decision });
    if (set.isFailure()) throw new Error('set');
    set.data.pullDomainEvents();

    const revised = set.data.revise({ countries: ['FR', 'XX'], ...decision });

    expect(revised.isFailure()).toBe(true);
    expect(set.data.countries).toEqual(['FR']);
    expect(set.data.pullDomainEvents()).toEqual([]);
  });

  it('is rebuilt from storage without recording anything', () => {
    const list = PassThroughCountries.fromSnapshot({ id: 'list-1', version: 3, countries: ['ES'] });

    expect(list.version).toBe(3);
    expect(list.toSnapshot()).toEqual({ id: 'list-1', version: 3, countries: ['ES'] });
    expect(list.pullDomainEvents()).toEqual([]);
  });
});
