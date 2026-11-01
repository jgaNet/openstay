import { SearchArea } from '@Contexts/Booking/Domain/Search/SearchArea';

const reason = (result: ReturnType<typeof SearchArea.from>) => {
  if (result.isSuccess()) throw new Error('Expected a refusal');
  return result.error.type;
};

const BOX = { south: '38.70', west: '-9.20', north: '38.80', east: '-9.10' };

describe('SearchArea', () => {
  it('is no area at all when no edge is given, or only blank ones', () => {
    const none = SearchArea.from({});
    expect(none.isSuccess() && none.data).toBeUndefined();
    const blankEdges = SearchArea.from({ south: ' ', west: '', north: '', east: '' });
    expect(blankEdges.isSuccess() && blankEdges.data).toBeUndefined();
  });

  it('is a box of four numbers, its edges as degrees', () => {
    const result = SearchArea.from(BOX);
    if (result.isFailure()) throw new Error(result.error.type);
    expect(result.data?.fields).toEqual({ south: 38.7, west: -9.2, north: 38.8, east: -9.1 });
  });

  it('takes a box whose edges are equal, and the edges of both ranges', () => {
    expect(SearchArea.from({ south: '10', west: '5', north: '10', east: '5' }).isSuccess()).toBe(true);
    expect(SearchArea.from({ south: '-90', west: '-180', north: '90', east: '180' }).isSuccess()).toBe(true);
  });

  it('refuses a box with some of its edges and not all', () => {
    expect(reason(SearchArea.from({ south: '38.7', west: '-9.2', north: '38.8' }))).toBe('AreaEdgesIncomplete');
    expect(reason(SearchArea.from({ south: '38.7' }))).toBe('AreaEdgesIncomplete');
  });

  it('refuses an edge that is not a number, or out of its range', () => {
    expect(reason(SearchArea.from({ ...BOX, north: 'north' }))).toBe('CoordinateNotANumber');
    expect(reason(SearchArea.from({ ...BOX, south: '-90.5' }))).toBe('CoordinateOutOfRange');
    expect(reason(SearchArea.from({ ...BOX, east: '180.1' }))).toBe('CoordinateOutOfRange');
  });

  it('refuses a south above its north, or a west east of its east', () => {
    expect(reason(SearchArea.from({ ...BOX, south: '39', north: '38.8' }))).toBe('AreaInverted');
    expect(reason(SearchArea.from({ ...BOX, west: '-9', east: '-9.5' }))).toBe('AreaInverted');
  });
});
