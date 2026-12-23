import { OpenRouteServiceTripRoutes } from './OpenRouteServiceTripRoutes';

/** The legs openrouteservice measures (ADR 229): one matrix through the points, each point's distance and duration to the next. */
const points = [
  { lat: 43.95, lng: 4.81 },
  { lat: 43.53, lng: 5.45 },
  { lat: 43.7, lng: 7.27 },
];
const answering = (status: number, body: unknown) => {
  const asked: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    asked.push({ url, init });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { asked, routes: new OpenRouteServiceTripRoutes('the-key', 'http://ors', fetcher) };
};

describe('openrouteservice’s legs', () => {
  it('asks one matrix from each point to the next and reads its diagonal as kilometres and minutes', async () => {
    const { asked, routes } = answering(200, {
      distances: [
        [82345, 300000],
        [0, 177890],
      ],
      durations: [
        [3961, 9999],
        [0, 6601],
      ],
    });
    const legs = await routes.legsThrough(points, 'driving');
    expect(legs.data).toEqual([
      { distanceKm: 82.3, minutes: 67 },
      { distanceKm: 177.9, minutes: 111 },
    ]);
    expect(asked[0].url).toBe('http://ors/v2/matrix/driving-car');
    expect(JSON.parse(String(asked[0].init.body))).toMatchObject({
      locations: [
        [4.81, 43.95],
        [5.45, 43.53],
        [7.27, 43.7],
      ],
      sources: [0, 1],
      destinations: [1, 2],
      metrics: ['distance', 'duration'],
    });
    expect((asked[0].init.headers as Record<string, string>).authorization).toBe('the-key');
  });

  it('refuses public transport as RoutesNotConfigured, and an error or an answer it cannot read as RoutesUnavailable', async () => {
    expect((await answering(200, {}).routes.legsThrough(points, 'transit')).error?.type).toBe('RoutesNotConfigured');
    expect((await answering(503, {}).routes.legsThrough(points, 'driving')).error?.type).toBe('RoutesUnavailable');
    expect((await answering(200, 'nope').routes.legsThrough(points, 'driving')).error?.type).toBe('RoutesUnavailable');
    expect((await answering(200, { durations: [[1]] }).routes.legsThrough(points, 'driving')).error?.type).toBe(
      'RoutesUnavailable',
    );
  });
});
