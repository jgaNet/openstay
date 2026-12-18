import { TravelMode } from '@Contexts/Booking/Domain/Search/Search';
import { OpenRouteServiceTravelTimes } from '@Contexts/Booking/Infrastructure/OpenRouteServiceTravelTimes';

describe('OpenRouteServiceTravelTimes (ADR 175)', () => {
  const from = { latitude: 48.85, longitude: 2.35 };
  const journeyBy = (mode: TravelMode) => ({ mode, within: 60, departAt: new Date('2026-12-18T09:00:00Z') });
  const points = (n: number) => Array.from({ length: n }, (_, i) => ({ latitude: 48 + i / 100, longitude: 2 }));

  it("asks the matrix of the mode's profile with the key, the point first, and answers the minutes rounded up", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ durations: [[61, null, 0]] }), { status: 200 });
    }) as unknown as typeof fetch;
    const times = new OpenRouteServiceTravelTimes('the-key', fetcher, 'https://ors.test');
    const answered = await times.minutesFrom(from, points(3), journeyBy('walking'));
    expect(answered.data).toEqual([2, null, 0]);
    expect(calls[0].url).toBe('https://ors.test/v2/matrix/foot-walking');
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('the-key');
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.locations[0]).toEqual([2.35, 48.85]);
    expect(body.sources).toEqual([0]);
    expect(body.destinations).toEqual([1, 2, 3]);
  });

  it('asks fifty points at a time, and answers them in order', async () => {
    const sizes: number[] = [];
    const fetcher = (async (_: string, init: RequestInit) => {
      const n = JSON.parse(String(init.body)).destinations.length;
      sizes.push(n);
      return new Response(JSON.stringify({ durations: [Array.from({ length: n }, () => 600)] }), { status: 200 });
    }) as unknown as typeof fetch;
    const answered = await new OpenRouteServiceTravelTimes('k', fetcher).minutesFrom(
      from,
      points(120),
      journeyBy('driving'),
    );
    expect(sizes).toEqual([50, 50, 20]);
    expect(answered.data).toHaveLength(120);
  });

  it('answers TravelTimesUnavailable on an error status, an unreadable answer or no answer', async () => {
    const answer = (response: () => Promise<Response>) =>
      new OpenRouteServiceTravelTimes('k', (async () => response()) as unknown as typeof fetch).minutesFrom(
        from,
        points(1),
        journeyBy('cycling'),
      );
    expect((await answer(async () => new Response('no', { status: 403 }))).error?.type).toBe('TravelTimesUnavailable');
    expect((await answer(async () => new Response('{}', { status: 200 }))).error?.type).toBe('TravelTimesUnavailable');
    expect(
      (
        await answer(async () => {
          throw new TypeError('fetch failed');
        })
      ).error?.type,
    ).toBe('TravelTimesUnavailable');
  });

  it('times no journey by public transport: it has no timetable', async () => {
    const fetcher = (async () => {
      throw new Error('never asked');
    }) as unknown as typeof fetch;
    const answered = await new OpenRouteServiceTravelTimes('k', fetcher).minutesFrom(
      from,
      points(1),
      journeyBy('transit'),
    );
    expect(answered.error?.type).toBe('TravelTimesNotConfigured');
  });
});
