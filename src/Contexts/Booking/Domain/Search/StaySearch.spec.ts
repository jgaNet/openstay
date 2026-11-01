import { StaySearch } from '@Contexts/Booking/Domain/Search/StaySearch';

const BOX = { south: 38.6, west: -9.3, north: 38.8, east: -9.0 };

describe('StaySearch with an area (ADR 18)', () => {
  it('is a search of an area alone, with no city', () => {
    const search = StaySearch.create(BOX);
    expect(search.data?.details).toMatchObject({ area: BOX, guests: 1, amenities: [], pets: false });
    expect(search.data?.details.city).toBeUndefined();
  });

  it('is a search of a city and an area together', () => {
    const search = StaySearch.create({ ...BOX, city: ' Lisbon ' });
    expect(search.data?.details).toMatchObject({ city: 'Lisbon', area: BOX });
  });

  it('is a search of a city alone, as before', () => {
    const search = StaySearch.create({ city: 'Lisbon' });
    expect(search.data?.details.area).toBeUndefined();
  });

  it.each([
    ['neither a city nor an area', {}, 'BlankCity'],
    ['a blank city and no area', { city: '  ' }, 'BlankCity'],
    ['a box with some of its edges', { city: 'Lisbon', south: 38.6 }, 'PartialArea'],
    ['a box whose south is above its north', { ...BOX, south: 39 }, 'SouthAboveNorth'],
  ])('refuses %s', (_, fields, type) => {
    const search = StaySearch.create(fields);
    expect(search.isFailure()).toBe(true);
    expect(search.error?.type).toBe(type);
  });
});
