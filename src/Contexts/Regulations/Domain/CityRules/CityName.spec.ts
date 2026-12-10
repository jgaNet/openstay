import { CityName } from './CityName';
import { InvalidCity } from './CityRulesExceptions';

describe('CityName', () => {
  it('is kept trimmed and in lower case, as search names a city', () => {
    expect(CityName.create('  Paris ').data?.value).toBe('paris');
    expect(CityName.create('SAN SEBASTIÁN').data?.value).toBe('san sebastián');
    expect(CityName.normalise('  Lyon')).toBe('lyon');
  });

  it('refuses a city with no name', () => {
    for (const raw of ['', '   ', undefined as unknown as string, null as unknown as string]) {
      expect(CityName.create(raw).error).toBeInstanceOf(InvalidCity);
    }
  });
});
