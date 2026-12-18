import { IResult, Result } from '@Architecture/Domain';

import { ITravelTimes, TimedJourney, TravelPoint } from '@Contexts/Booking/Application/Ports/ITravelTimes';
import { TravelTimesNotConfigured, TravelTimesUnavailable } from '@Contexts/Booking/Domain/Search/SearchExceptions';

/** Where the SNCF's Navitia answers, for the trains and coaches of France: its `sncf` coverage. */
export const NAVITIA_URL = 'https://api.sncf.com/v1/coverage/sncf';

/** How long Navitia has to answer, in milliseconds: an isochrone takes it longer than a route. */
export const NAVITIA_TIMEOUT_MS = 20_000;

/** The most bands one isochrone request asks for: Navitia takes ten boundaries. */
export const NAVITIA_BANDS = 10;

/** The narrowest band, in minutes: finer would only say a timetable's noise. */
const BAND_MIN_MINUTES = 5;

type Ring = [number, number][];
type Polygon = Ring[];

/** One band of an isochrone: the area reached between two durations, in seconds, as GeoJSON. */
interface Band {
  maxSeconds: number;
  polygons: Polygon[];
}

/**
 * The travel times of the timetables (ADR 176), from Navitia's isochrones: one `GET /isochrones` from the point, leaving at the
 * journey's time, in bands up to its minutes (ten at most, five minutes wide at least), walking to the first stop and from the last.
 * A listing in a band is answered the band's upper bound, rounded up to the minute: "at most so many minutes"; outside them all,
 * `null`. The key is the server's (`NAVITIA_API_KEY`), sent as Navitia asks, never stored or answered. An error status, an answer
 * that cannot be read or none in 20 seconds is `TravelTimesUnavailable`; any mode but `transit` is not Navitia's.
 */
export class NavitiaTravelTimes implements ITravelTimes {
  constructor(
    private readonly apiKey: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly baseUrl: string = NAVITIA_URL,
  ) {}

  async minutesFrom(from: TravelPoint, to: TravelPoint[], journey: TimedJourney): Promise<IResult<(number | null)[]>> {
    if (journey.mode !== 'transit') return Result.fail(new TravelTimesNotConfigured(journey.mode));
    if (to.length === 0) return Result.ok([]);
    const bands = await this.bands(from, journey);
    if (bands.isFailure()) return bands;
    return Result.ok(
      to.map(point => {
        const band = bands.data.find(each => each.polygons.some(polygon => inPolygon(point, polygon)));
        return band ? Math.min(Math.ceil(band.maxSeconds / 60), journey.within) : null;
      }),
    );
  }

  private async bands(from: TravelPoint, journey: TimedJourney): Promise<IResult<Band[]>> {
    const query = new URLSearchParams({
      from: `${from.longitude};${from.latitude}`,
      datetime: navitiaDateTime(journey.departAt),
      max_duration: String(journey.within * 60),
    });
    for (const minutes of boundariesOf(journey.within)) query.append('boundary_duration[]', String(minutes * 60));
    let response: Response;
    try {
      response = await this.fetcher(`${this.baseUrl}/isochrones?${query}`, {
        headers: { authorization: this.apiKey, accept: 'application/json' },
        signal: AbortSignal.timeout(NAVITIA_TIMEOUT_MS),
      });
    } catch (error) {
      return Result.fail(new TravelTimesUnavailable(error instanceof Error ? error.name : 'fetch failed'));
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return Result.fail(new TravelTimesUnavailable(`status ${response.status}, not JSON`));
    }
    // Navitia answers a point it cannot place, or from which nothing leaves in time, with an error of its own: nothing is reached.
    const id = (body as { error?: { id?: unknown } })?.error?.id;
    if (!response.ok && (id === 'no_origin' || id === 'unknown_object' || id === 'no_solution')) return Result.ok([]);
    if (!response.ok) return Result.fail(new TravelTimesUnavailable(`status ${response.status}`));
    const isochrones = (body as { isochrones?: unknown })?.isochrones;
    if (!Array.isArray(isochrones)) return Result.fail(new TravelTimesUnavailable('no isochrones'));
    const bands: Band[] = [];
    for (const isochrone of isochrones as { max_duration?: unknown; geojson?: unknown }[]) {
      const polygons = polygonsOf(isochrone.geojson);
      if (typeof isochrone.max_duration !== 'number' || polygons === null)
        return Result.fail(new TravelTimesUnavailable('an isochrone that cannot be read'));
      bands.push({ maxSeconds: isochrone.max_duration, polygons });
    }
    return Result.ok(bands.sort((a, b) => a.maxSeconds - b.maxSeconds));
  }
}

/** The bands' upper bounds, in minutes: up to ten, at least five minutes wide, the last the journey's own minutes. */
export function boundariesOf(within: number): number[] {
  const width = Math.max(BAND_MIN_MINUTES, Math.ceil(within / NAVITIA_BANDS / BAND_MIN_MINUTES) * BAND_MIN_MINUTES);
  const bounds: number[] = [];
  for (let minutes = width; minutes < within; minutes += width) bounds.push(minutes);
  return [...bounds, within];
}

/** A moment as Navitia reads it, `YYYYMMDDTHHmmss`, in UTC: Navitia reads it in its coverage's time, an hour or two off at most. */
function navitiaDateTime(at: Date): string {
  return at.toISOString().replace(/[-:]/g, '').slice(0, 15);
}

/** The polygons of a GeoJSON Polygon or MultiPolygon, each as rings of [longitude, latitude]; anything else is `null`. */
function polygonsOf(geojson: unknown): Polygon[] | null {
  const shape = geojson as { type?: unknown; coordinates?: unknown } | null;
  if (!shape || !Array.isArray(shape.coordinates)) return null;
  if (shape.type === 'Polygon') return [shape.coordinates as Polygon];
  if (shape.type === 'MultiPolygon') return shape.coordinates as Polygon[];
  return null;
}

/** Whether a point is in a polygon: inside its outer ring and in none of its holes (an even-odd ray cast). */
export function inPolygon(point: TravelPoint, polygon: Polygon): boolean {
  const [outer, ...holes] = polygon;
  return outer !== undefined && inRing(point, outer) && !holes.some(hole => inRing(point, hole));
}

function inRing({ latitude: y, longitude: x }: TravelPoint, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
