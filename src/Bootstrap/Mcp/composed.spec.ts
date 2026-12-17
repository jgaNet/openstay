import { loadExposures } from './exposure';
import { addDays, adviceOf, areaAround, COMPOSED_TOOLS, gapsOf, mergePlaces, widenArea, windowsOf } from './composed';

const nights = (from: string, free: boolean[]) =>
  free.map((available, index) => ({ date: addDays(from, index), available }));

describe('the assistant’s composed tools (ADR 170)', () => {
  it('ask only tools the server serves, and are named apart from them', () => {
    const served = new Set(loadExposures(process.cwd()).map(exposure => exposure.mcp.name));
    for (const composed of COMPOSED_TOOLS) {
      expect({ tool: composed.tool.name, served: served.has(composed.tool.name) }).toEqual({
        tool: composed.tool.name,
        served: false,
      });
      for (const asked of composed.asks)
        expect({ tool: composed.tool.name, asked, served: served.has(asked) }).toEqual({
          tool: composed.tool.name,
          asked,
          served: true,
        });
    }
  });

  it('find the stays of a length inside the runs of free nights, one after the other', () => {
    expect(windowsOf(nights('2027-05-01', [true, true, true, false, true, true, true, true, true, true]), 3)).toEqual([
      { checkIn: '2027-05-01', checkOut: '2027-05-04' },
      { checkIn: '2027-05-05', checkOut: '2027-05-08' },
      { checkIn: '2027-05-08', checkOut: '2027-05-11' },
    ]);
    expect(windowsOf(nights('2027-05-01', [true, true, false, true]), 3)).toEqual([]);
  });

  it('find the short gaps between two booked nights, not the free nights at either end', () => {
    expect(gapsOf(nights('2027-05-01', [true, false, true, false, true, true, true, false, true]))).toEqual([
      ['2027-05-03'],
    ]);
  });

  it('advise from the listing’s own figures, and say nothing a listing already does', () => {
    const free = nights(
      '2027-05-01',
      Array.from({ length: 60 }, () => true),
    );
    const listing = {
      id: 'l',
      title: 'Home',
      minNights: 1,
      lastMinute: null,
      discounts: { weeklyPercent: 0, monthlyPercent: 0 },
    };
    expect(adviceOf(listing, { occupancy: 0 }, free, '2027-05-01').map(advice => advice.kind)).toEqual([
      'last-minute',
      'long-stays',
      'low-occupancy',
    ]);
    const priced = {
      ...listing,
      lastMinute: { withinDays: 7, percent: 10 },
      discounts: { weeklyPercent: 10, monthlyPercent: 0 },
    };
    expect(adviceOf(priced, { occupancy: 90 }, free, '2027-05-01').map(advice => advice.kind)).toEqual(['high-demand']);
  });

  it('turn a point and a radius into the area a search reads, and widen an area by half its size each side', () => {
    const area = areaAround(45, 5, 111.195);
    expect(area.south).toBeCloseTo(44, 5);
    expect(area.north).toBeCloseTo(46, 5);
    expect(area.east - 5).toBeCloseTo(1 / Math.cos(Math.PI / 4), 4);
    expect(areaAround(89.9, 0, 300).north).toBe(90);
    expect(widenArea({ south: 44, west: 4, north: 46, east: 6 })).toEqual({ south: 43, west: 3, north: 47, east: 7 });
  });

  it('merge the places one listing from each in turn, each once, named by the place that found it first', () => {
    const merged = mergePlaces(
      [
        { label: 'A', listings: [{ id: '1' }, { id: '2' }, { id: '3' }] },
        { label: 'B', listings: [{ id: '2' }, { id: '4' }] },
      ],
      false,
    );
    expect(merged).toEqual([
      { id: '1', place: 'A' },
      { id: '2', place: 'B' },
      { id: '4', place: 'B' },
      { id: '3', place: 'A' },
    ]);
  });
});
