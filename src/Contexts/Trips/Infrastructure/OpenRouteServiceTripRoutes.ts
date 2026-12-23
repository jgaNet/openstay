import { IResult, Result } from '@Architecture/Domain';

import { ITripRoutes, MeasuredLeg } from '@Contexts/Trips/Application/Ports/ITripRoutes';
import { LegMode, LegPoint } from '@Contexts/Trips/Domain/Trip/TripLegs';
import { RoutesNotConfigured, RoutesUnavailable } from '@Contexts/Trips/Domain/Trip/TripExceptions';

/** How long openrouteservice has to answer, in milliseconds. */
const TIMEOUT_MS = 10_000;

/** openrouteservice's profile for each mode it routes: the roads, paths and tracks, no timetable. */
const PROFILES: Partial<Record<LegMode, string>> = {
  driving: 'driving-car',
  cycling: 'cycling-regular',
  walking: 'foot-walking',
};

/**
 * The legs of openrouteservice's matrix (ADR 229, as ADR 175 times the search's journeys): one `POST /v2/matrix/{profile}` through
 * every point, the distance in metres and the duration in seconds of each point to the next, as kilometres to one decimal and minutes
 * rounded up. The key is the server's (`OPENROUTESERVICE_API_KEY`), never stored or answered. Public transport has no profile:
 * `RoutesNotConfigured`. An error status, an answer that cannot be read or no answer in 10 seconds is `RoutesUnavailable`.
 */
export class OpenRouteServiceTripRoutes implements ITripRoutes {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async legsThrough(points: LegPoint[], mode: LegMode): Promise<IResult<(MeasuredLeg | null)[]>> {
    const profile = PROFILES[mode];
    if (!profile) return Result.fail(new RoutesNotConfigured(mode));
    if (points.length < 2) return Result.ok([]);
    let response: Response;
    try {
      response = await this.fetcher(`${this.baseUrl}/v2/matrix/${profile}`, {
        method: 'POST',
        headers: { authorization: this.apiKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          locations: points.map(point => [point.lng, point.lat]),
          sources: points.slice(0, -1).map((_, i) => i),
          destinations: points.slice(1).map((_, i) => i + 1),
          metrics: ['distance', 'duration'],
          units: 'm',
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      return Result.fail(new RoutesUnavailable(error instanceof Error ? error.name : 'fetch failed'));
    }
    if (!response.ok) return Result.fail(new RoutesUnavailable(`status ${response.status}`));
    let body: { distances?: unknown; durations?: unknown };
    try {
      body = (await response.json()) as typeof body;
    } catch {
      return Result.fail(new RoutesUnavailable('not JSON'));
    }
    const legs = points.length - 1;
    const rows = (matrix: unknown) =>
      Array.isArray(matrix) && matrix.length === legs && matrix.every(row => Array.isArray(row) && row.length === legs)
        ? (matrix as unknown[][])
        : null;
    const distances = rows(body?.distances);
    const durations = rows(body?.durations);
    if (!distances || !durations) return Result.fail(new RoutesUnavailable('no distances or durations'));
    const finite = (value: unknown): value is number =>
      typeof value === 'number' && Number.isFinite(value) && value >= 0;
    // Row i is from point i, column i to point i + 1: the leg from a point to the next is the matrix's diagonal.
    return Result.ok(
      Array.from({ length: legs }, (_, i) => {
        const metres = distances[i][i];
        const seconds = durations[i][i];
        return finite(metres) && finite(seconds)
          ? { distanceKm: Math.round(metres / 100) / 10, minutes: Math.ceil(seconds / 60) }
          : null;
      }),
    );
  }
}
