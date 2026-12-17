import { ExperienceSearch, cursorOf, distanceKm } from './ExperienceSearch';

const typeOf = (error: unknown) => (error as { type?: string }).type;
const LA_ROCHELLE = { latitude: 46.1591, longitude: -1.1517 };

describe('ExperienceSearch (the experience-catalog storm)', () => {
  it('takes a point as text, 25 km and 20 experiences when left out, a category and a cursor', () => {
    expect(ExperienceSearch.create({ lat: '46.1591', lng: '-1.1517' }).data?.value).toEqual({
      ...LA_ROCHELLE,
      radiusKm: 25,
      category: null,
      dates: null,
      free: false,
      ceiling: null,
      after: null,
      limit: 20,
    });
    const cursor = cursorOf({ distanceKm: 3.5, id: 'exp-1' });
    expect(
      ExperienceSearch.create({ lat: '46', lng: '-1', radiusKm: '100', category: 'nature', cursor, limit: '50' }).data
        ?.value,
    ).toMatchObject({ radiusKm: 100, category: 'nature', after: { distanceKm: 3.5, id: 'exp-1' }, limit: 50 });
  });

  it('refuses each value that makes no sense by its own name', () => {
    expect(typeOf(ExperienceSearch.create({ lng: '1' }).error)).toBe('InvalidSearchPoint');
    expect(typeOf(ExperienceSearch.create({ lat: '91', lng: '1' }).error)).toBe('InvalidSearchPoint');
    expect(typeOf(ExperienceSearch.create({ lat: 'north', lng: '1' }).error)).toBe('InvalidSearchPoint');
    expect(typeOf(ExperienceSearch.create({ lat: '1', lng: '1', radiusKm: '0' }).error)).toBe('InvalidRadius');
    expect(typeOf(ExperienceSearch.create({ lat: '1', lng: '1', radiusKm: '101' }).error)).toBe('InvalidRadius');
    expect(typeOf(ExperienceSearch.create({ lat: '1', lng: '1', category: 'beaches' }).error)).toBe(
      'InvalidSearchCategory',
    );
    expect(typeOf(ExperienceSearch.create({ lat: '1', lng: '1', limit: '0' }).error)).toBe('InvalidLimit');
    expect(typeOf(ExperienceSearch.create({ lat: '1', lng: '1', limit: '51' }).error)).toBe('InvalidLimit');
    expect(typeOf(ExperienceSearch.create({ lat: '1', lng: '1', limit: '2.5' }).error)).toBe('InvalidLimit');
    expect(typeOf(ExperienceSearch.create({ lat: '1', lng: '1', cursor: 'garbage' }).error)).toBe('InvalidCursor');
  });

  it('takes days from and to, both given, to on or after from and at most 31 days after it', () => {
    const on = (from?: string, to?: string) => ExperienceSearch.create({ lat: '1', lng: '1', from, to });
    expect(on('2027-03-01', '2027-03-01').data?.value.dates).toEqual({ from: '2027-03-01', to: '2027-03-01' });
    expect(on('2027-03-01', '2027-04-01').data?.value.dates).toEqual({ from: '2027-03-01', to: '2027-04-01' });
    expect(typeOf(on('2027-03-01', '2027-04-02').error)).toBe('SearchDatesTooFarApart');
    expect(typeOf(on('2027-03-02', '2027-03-01').error)).toBe('InvalidSearchDates');
    expect(typeOf(on('2027-03-01').error)).toBe('InvalidSearchDates');
    expect(typeOf(on(undefined, '2027-03-01').error)).toBe('InvalidSearchDates');
    expect(typeOf(on('2027-02-30', '2027-03-01').error)).toBe('InvalidSearchDates');
    expect(typeOf(on('01/03/2027', '2027-03-01').error)).toBe('InvalidSearchDates');
  });

  it('takes free=true, or a ceiling maxPrice with its currency, both given, and refuses anything else by name', () => {
    const on = (price: { free?: string; maxPrice?: string; currency?: string }) =>
      ExperienceSearch.create({ lat: '1', lng: '1', ...price });
    expect(on({ free: 'true' }).data?.value).toMatchObject({ free: true, ceiling: null });
    expect(on({ maxPrice: '2500', currency: 'EUR' }).data?.value).toMatchObject({
      free: false,
      ceiling: { maxPrice: 2500, currency: 'EUR' },
    });
    expect(on({ maxPrice: '0', currency: 'JPY' }).data?.value.ceiling).toEqual({ maxPrice: 0, currency: 'JPY' });
    expect(typeOf(on({ free: 'false' }).error)).toBe('InvalidSearchPrice');
    expect(typeOf(on({ free: 'yes' }).error)).toBe('InvalidSearchPrice');
    expect(typeOf(on({ maxPrice: '2500' }).error)).toBe('InvalidSearchPrice');
    expect(typeOf(on({ currency: 'EUR' }).error)).toBe('InvalidSearchPrice');
    expect(typeOf(on({ maxPrice: '-1', currency: 'EUR' }).error)).toBe('InvalidSearchPrice');
    expect(typeOf(on({ maxPrice: '12.5', currency: 'EUR' }).error)).toBe('InvalidSearchPrice');
    expect(typeOf(on({ maxPrice: '2500', currency: 'USD' }).error)).toBe('UnknownCurrency');
    expect(typeOf(on({ maxPrice: '2500', currency: 'eur' }).error)).toBe('UnknownCurrency');
  });

  it('measures distances along the Earth and bounds a box that holds the whole circle', () => {
    expect(distanceKm(LA_ROCHELLE, LA_ROCHELLE)).toBe(0);
    // La Rochelle to Paris is about 400 km.
    expect(distanceKm(LA_ROCHELLE, { latitude: 48.8566, longitude: 2.3522 })).toBeGreaterThan(390);
    expect(distanceKm(LA_ROCHELLE, { latitude: 48.8566, longitude: 2.3522 })).toBeLessThan(410);

    const search = ExperienceSearch.create({ lat: '46.1591', lng: '-1.1517', radiusKm: '10' }).data!;
    const { south, north, west, east } = search.box;
    expect(distanceKm(LA_ROCHELLE, { latitude: north, longitude: LA_ROCHELLE.longitude })).toBeGreaterThanOrEqual(10);
    expect(distanceKm(LA_ROCHELLE, { latitude: south, longitude: LA_ROCHELLE.longitude })).toBeGreaterThanOrEqual(10);
    expect(distanceKm(LA_ROCHELLE, { latitude: LA_ROCHELLE.latitude, longitude: east })).toBeGreaterThanOrEqual(10);
    expect(distanceKm(LA_ROCHELLE, { latitude: LA_ROCHELLE.latitude, longitude: west })).toBeGreaterThanOrEqual(10);
  });

  it('takes a place within its radius and after its cursor only, by distance then by id', () => {
    const search = ExperienceSearch.create({
      lat: '0',
      lng: '0',
      radiusKm: '10',
      cursor: cursorOf({ distanceKm: 5, id: 'm' }),
    }).data!;
    expect(search.takes(11, 'z')).toBe(false);
    expect(search.takes(4, 'z')).toBe(false);
    expect(search.takes(5, 'a')).toBe(false);
    expect(search.takes(5, 'm')).toBe(false);
    expect(search.takes(5, 'n')).toBe(true);
    expect(search.takes(6, 'a')).toBe(true);
  });

  it('looks at every longitude when its box crosses the antimeridian', () => {
    expect(ExperienceSearch.create({ lat: '0', lng: '179.9', radiusKm: '50' }).data!.box).toMatchObject({
      west: -180,
      east: 180,
    });
  });
});
