import { TravelMode } from '@Contexts/Booking/Domain/Search/Search';
import { boundariesOf, inPolygon, NavitiaTravelTimes } from '@Contexts/Booking/Infrastructure/NavitiaTravelTimes';

/** A square of the map around a point, `half` degrees each way, as a GeoJSON ring of [longitude, latitude]. */
const square = (longitude: number, latitude: number, half: number): [number, number][] => [
  [longitude - half, latitude - half],
  [longitude + half, latitude - half],
  [longitude + half, latitude + half],
  [longitude - half, latitude + half],
  [longitude - half, latitude - half],
];

describe('NavitiaTravelTimes (ADR 176)', () => {
  const from = { latitude: 45.76, longitude: 4.86 };
  const journey = (mode: TravelMode = 'transit', within = 60) => ({
    mode,
    within,
    departAt: new Date('2027-03-12T09:00:00Z'),
  });
  // Two bands around Lyon: 30 minutes within 0.1°, 60 minutes within 0.5°, with a hole where no train goes.
  const isochrones = {
    isochrones: [
      { min_duration: 1800, max_duration: 3600, geojson: { type: 'MultiPolygon', coordinates: [[square(4.86, 45.76, 0.5), square(5.2, 45.76, 0.05)]] } },
      { min_duration: 0, max_duration: 1800, geojson: { type: 'Polygon', coordinates: [square(4.86, 45.76, 0.1)] } },
    ],
  }; // prettier-ignore

  it("asks the isochrones from the point at the journey's time, in bands up to its minutes, with the key", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(isochrones), { status: 200 });
    }) as unknown as typeof fetch;
    const answered = await new NavitiaTravelTimes('the-key', fetcher, 'https://navitia.test/coverage/sncf').minutesFrom(
      from,
      [
        { latitude: 45.77, longitude: 4.87 },
        { latitude: 45.9, longitude: 4.7 },
        { latitude: 45.76, longitude: 5.2 },
        { latitude: 48.85, longitude: 2.35 },
      ],
      journey(),
    );
    expect(answered.data).toEqual([30, 60, null, null]);
    const url = new URL(calls[0].url);
    expect(url.pathname).toBe('/coverage/sncf/isochrones');
    expect(url.searchParams.get('from')).toBe('4.86;45.76');
    expect(url.searchParams.get('datetime')).toBe('20270312T090000');
    expect(url.searchParams.get('max_duration')).toBe('3600');
    expect(url.searchParams.getAll('boundary_duration[]')).toEqual(['600', '1200', '1800', '2400', '3000', '3600']);
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('the-key');
  });

  it('cuts at most ten bands, five minutes wide at least, the last the journey itself', () => {
    expect(boundariesOf(15)).toEqual([5, 10, 15]);
    expect(boundariesOf(240)).toEqual([25, 50, 75, 100, 125, 150, 175, 200, 225, 240]);
    expect(boundariesOf(3)).toEqual([3]);
  });

  it('reads a point in a polygon and out of its holes', () => {
    const polygon = [square(0, 0, 1), square(0.5, 0.5, 0.1)];
    expect(inPolygon({ latitude: 0, longitude: 0 }, polygon)).toBe(true);
    expect(inPolygon({ latitude: 0.5, longitude: 0.5 }, polygon)).toBe(false);
    expect(inPolygon({ latitude: 2, longitude: 0 }, polygon)).toBe(false);
  });

  it('reaches nothing from a point Navitia cannot place, and is unavailable on an error, an unreadable answer or none', async () => {
    const answer = (response: () => Promise<Response>, mode: TravelMode = 'transit') =>
      new NavitiaTravelTimes('k', (async () => response()) as unknown as typeof fetch).minutesFrom(
        from,
        [{ latitude: 45.77, longitude: 4.87 }],
        journey(mode),
      );
    const noOrigin = await answer(
      async () => new Response(JSON.stringify({ error: { id: 'no_origin' } }), { status: 404 }),
    );
    expect(noOrigin.data).toEqual([null]);
    expect((await answer(async () => new Response('{}', { status: 401 }))).error?.type).toBe('TravelTimesUnavailable');
    expect((await answer(async () => new Response('{}', { status: 200 }))).error?.type).toBe('TravelTimesUnavailable');
    expect(
      (
        await answer(async () => {
          throw new TypeError('fetch failed');
        })
      ).error?.type,
    ).toBe('TravelTimesUnavailable');
    expect((await answer(async () => new Response('{}'), 'driving')).error?.type).toBe('TravelTimesNotConfigured');
  });
});
