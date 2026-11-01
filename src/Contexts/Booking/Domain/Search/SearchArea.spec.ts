import { SearchArea } from '@Contexts/Booking/Domain/Search/SearchArea';

const BOX = { south: 38.6, west: -9.3, north: 38.8, east: -9.0 };

describe('SearchArea', () => {
  it('is none when a search gives no edge', () => {
    expect(SearchArea.fromEdges({}).data).toBeUndefined();
  });

  it('takes its four edges, a line or a point included', () => {
    expect(SearchArea.fromEdges(BOX).data?.details).toEqual(BOX);
    expect(SearchArea.fromEdges({ south: 1, west: 2, north: 1, east: 2 }).isSuccess()).toBe(true);
  });

  it.each([
    [{ south: 38.6, west: -9.3, north: 38.8 }, 'PartialArea'],
    [{ south: 38.6 }, 'PartialArea'],
    [{ ...BOX, south: 91 }, 'InvalidLatitude'],
    [{ ...BOX, north: NaN }, 'InvalidLatitude'],
    [{ ...BOX, west: -181 }, 'InvalidLongitude'],
    [{ ...BOX, east: Infinity }, 'InvalidLongitude'],
    [{ ...BOX, south: 39 }, 'SouthAboveNorth'],
    [{ ...BOX, west: -8 }, 'WestEastOfEast'],
  ])('refuses %j', (edges, type) => {
    const area = SearchArea.fromEdges(edges);
    expect(area.isFailure()).toBe(true);
    expect(area.error?.type).toBe(type);
  });
});
