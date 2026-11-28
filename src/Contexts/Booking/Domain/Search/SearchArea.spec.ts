import { Search } from './Search';

const BOX = { south: '38.7', west: '-9.2', north: '38.8', east: '-9.1' };

/** The refusal's type when the search is refused, or null when it is made. */
function refusalOf(raw: Parameters<typeof Search.create>[0]): string | null {
  const search = Search.create(raw);
  return search.isFailure() ? search.error.type : null;
}

describe('Search by an area', () => {
  it('takes an area with no city, and reads its edges as text or as numbers', () => {
    const search = Search.create({ south: '38.7', west: -9.2, north: 38.8, east: '-9.1' });
    if (search.isFailure()) throw new Error('expected a search');
    expect(search.data.value.city).toBeNull();
    expect(search.data.value.area).toEqual({ south: 38.7, west: -9.2, north: 38.8, east: -9.1 });
  });

  it('takes an area with a city, and no area when none is given', () => {
    const both = Search.create({ city: 'Lisbon', ...BOX });
    const cityOnly = Search.create({ city: 'Lisbon' });
    if (both.isFailure() || cityOnly.isFailure()) throw new Error('expected searches');
    expect(both.data.value).toMatchObject({
      city: 'Lisbon',
      area: { south: 38.7, west: -9.2, north: 38.8, east: -9.1 },
    });
    expect(cityOnly.data.value.area).toBeNull();
  });

  it('keeps the edges inclusive: a box of one point is a box', () => {
    expect(refusalOf({ south: '38.7', west: '-9.2', north: '38.7', east: '-9.2' })).toBeNull();
  });

  it('refuses a search with neither a city nor an area', () => {
    expect(refusalOf({ guests: '2' })).toBe('SearchNeedsCityOrArea');
  });

  it('refuses a blank city, even with an area', () => {
    expect(refusalOf({ city: '   ', ...BOX })).toBe('SearchNeedsCity');
  });

  it('refuses an area with some of its edges and not all', () => {
    expect(refusalOf({ city: 'Lisbon', south: '38.7', west: '-9.2', north: '38.8' })).toBe('AreaEdgesPartial');
    expect(refusalOf({ south: '38.7' })).toBe('AreaEdgesPartial');
  });

  it('refuses a south above its north, and a west east of its east', () => {
    expect(refusalOf({ ...BOX, south: '39', north: '38' })).toBe('SouthAboveNorth');
    expect(refusalOf({ ...BOX, west: '-9.0', east: '-9.1' })).toBe('WestEastOfEast');
  });

  it('refuses an edge out of range, or not a number', () => {
    expect(refusalOf({ ...BOX, north: '91' })).toBe('InvalidCoordinate');
    expect(refusalOf({ ...BOX, east: '-180.5' })).toBe('InvalidCoordinate');
    expect(refusalOf({ ...BOX, east: 'east' })).toBe('InvalidCoordinate');
    expect(refusalOf({ ...BOX, east: '' })).toBe('InvalidCoordinate');
  });
});
