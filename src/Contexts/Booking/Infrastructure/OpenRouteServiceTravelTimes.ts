import { IResult, Result } from '@Architecture/Domain';

import { ITravelTimes, TimedJourney, TravelPoint } from '@Contexts/Booking/Application/Ports/ITravelTimes';
import { TravelTimesNotConfigured } from '@Contexts/Booking/Domain/Search/SearchExceptions';
import { TravelMode } from '@Contexts/Booking/Domain/Search/Search';
import { TravelTimesUnavailable } from '@Contexts/Booking/Domain/Search/SearchExceptions';

/** Where openrouteservice answers. */
export const OPENROUTESERVICE_URL = 'https://api.openrouteservice.org';

/** How long openrouteservice has to answer one request, in milliseconds. */
export const OPENROUTESERVICE_TIMEOUT_MS = 10_000;

/** The most points one request asks for, the starting point aside: the public plan's matrix takes a few thousand routes. */
export const OPENROUTESERVICE_BATCH = 50;

/** openrouteservice's profile for each mode it times: the roads, paths and tracks, no timetable. */
const PROFILES: Partial<Record<TravelMode, string>> = {
  driving: 'driving-car',
  cycling: 'cycling-regular',
  walking: 'foot-walking',
};

/**
 * The travel times of openrouteservice's matrix (ADR 175): one `POST /v2/matrix/{profile}` for each fifty points, the starting
 * point as the only source, the durations in seconds rounded up to minutes. The key is the server's (`OPENROUTESERVICE_API_KEY`),
 * never stored or answered. An error status, an answer that cannot be read or no answer in 10 seconds is `TravelTimesUnavailable`.
 */
export class OpenRouteServiceTravelTimes implements ITravelTimes {
  constructor(
    private readonly apiKey: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly baseUrl: string = OPENROUTESERVICE_URL,
  ) {}

  async minutesFrom(from: TravelPoint, to: TravelPoint[], journey: TimedJourney): Promise<IResult<(number | null)[]>> {
    const mode = journey.mode;
    if (!PROFILES[mode]) return Result.fail(new TravelTimesNotConfigured(mode));
    const minutes: (number | null)[] = [];
    for (let start = 0; start < to.length; start += OPENROUTESERVICE_BATCH) {
      const batch = to.slice(start, start + OPENROUTESERVICE_BATCH);
      const answered = await this.batch(from, batch, mode);
      if (answered.isFailure()) return answered;
      minutes.push(...answered.data);
    }
    return Result.ok(minutes);
  }

  private async batch(from: TravelPoint, to: TravelPoint[], mode: TravelMode): Promise<IResult<(number | null)[]>> {
    const locations = [from, ...to].map(point => [point.longitude, point.latitude]);
    let response: Response;
    try {
      response = await this.fetcher(`${this.baseUrl}/v2/matrix/${PROFILES[mode]}`, {
        method: 'POST',
        headers: { authorization: this.apiKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          locations,
          sources: [0],
          destinations: to.map((_, i) => i + 1),
          metrics: ['duration'],
        }),
        signal: AbortSignal.timeout(OPENROUTESERVICE_TIMEOUT_MS),
      });
    } catch (error) {
      return Result.fail(new TravelTimesUnavailable(error instanceof Error ? error.name : 'fetch failed'));
    }
    if (!response.ok) return Result.fail(new TravelTimesUnavailable(`status ${response.status}`));
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return Result.fail(new TravelTimesUnavailable('not JSON'));
    }
    const row = (body as { durations?: unknown })?.durations;
    const durations = Array.isArray(row) && Array.isArray(row[0]) ? (row[0] as unknown[]) : null;
    if (durations === null || durations.length !== to.length)
      return Result.fail(new TravelTimesUnavailable('no durations'));
    return Result.ok(
      durations.map(seconds =>
        typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds / 60) : null,
      ),
    );
  }
}
