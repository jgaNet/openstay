import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ITravelTimes, TimedJourney, TravelPoint } from '@Contexts/Booking/Application/Ports/ITravelTimes';
import { TravelTimesNotConfigured, TravelTimesUnavailable } from '@Contexts/Booking/Domain/Search/SearchExceptions';

import { approachMinutes, kilometres, Timetable } from './Timetable';

/** How long a loaded timetable is kept before it is loaded again, in days: the SNCF publishes its timetables every day. */
export const TIMETABLE_REFRESH_DAYS = 7;

/** How long the timetable's address has to answer, in milliseconds, and the most bytes it is read to. */
export const TIMETABLE_TIMEOUT_MS = 60_000;
export const TIMETABLE_MAX_BYTES = 104_857_600;

/** Up to this distance, in kilometres, a listing is walked to from the starting point, with no train at all. */
const WALKED_KM = 1.5;

/** A timetable's zip from its address: the configured one, fetched with a timeout and a size limit. */
export function timetableAt(url: string, fetcher: typeof fetch = fetch): () => Promise<Uint8Array> {
  return async () => {
    const response = await fetcher(url, { signal: AbortSignal.timeout(TIMETABLE_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`The timetable answered ${response.status}`);
    const length = Number(response.headers.get('content-length') ?? 0);
    if (length > TIMETABLE_MAX_BYTES) throw new Error('The timetable is larger than it is read to');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > TIMETABLE_MAX_BYTES) throw new Error('The timetable is larger than it is read to');
    return bytes;
  };
}

/**
 * A journey by public transport timed by Akoste from a published timetable (ADR 177): the SNCF's trains and coaches, read from its
 * GTFS feed, loaded at the first journey asked and again once a week by the application's clock. From the starting point, the
 * stations within 25 km are reached by approach (on foot or by car, from the straight line); the trains are taken from the departure
 * on, changing in a station or across a city; a listing is reached from the stations within 25 km of it the same way, or on foot
 * when it is close enough. A feed that cannot be loaded is `TravelTimesUnavailable`, unless an earlier one is kept, which then answers.
 */
export class TimetableTravelTimes implements ITravelTimes {
  private timetable: { loadedAt: number; value: Timetable } | null = null;
  private loading: Promise<IResult<Timetable>> | null = null;

  constructor(
    private readonly load: () => Promise<Uint8Array>,
    private readonly clock: Clock,
  ) {}

  async minutesFrom(from: TravelPoint, to: TravelPoint[], journey: TimedJourney): Promise<IResult<(number | null)[]>> {
    if (journey.mode !== 'transit') return Result.fail(new TravelTimesNotConfigured(journey.mode));
    const timetable = await this.current();
    if (timetable.isFailure()) return timetable;
    const { day, second } = localOf(journey.departAt, timetable.data.timeZone);
    const arrivals = timetable.data.arrivalsFrom(from, day, second, journey.within * 60);
    return Result.ok(
      to.map(point => {
        let best = Infinity;
        const walked = kilometres(from, point);
        if (walked <= WALKED_KM) best = approachMinutes(walked);
        for (const { station, km } of timetable.data.stationsNear(point))
          best = Math.min(best, arrivals[station] / 60 + approachMinutes(km));
        const minutes = Math.ceil(best);
        return Number.isFinite(minutes) && minutes <= journey.within ? minutes : null;
      }),
    );
  }

  /** The timetable loaded, again when it is a week old; one load at a time, and the last one kept when a new one fails. */
  private async current(): Promise<IResult<Timetable>> {
    const now = this.clock().getTime();
    const fresh = this.timetable && now - this.timetable.loadedAt < TIMETABLE_REFRESH_DAYS * 86_400_000;
    if (fresh && this.timetable) return Result.ok(this.timetable.value);
    this.loading ??= this.loadNow(now).finally(() => (this.loading = null));
    const loaded = await this.loading;
    if (loaded.isFailure() && this.timetable) return Result.ok(this.timetable.value);
    return loaded;
  }

  private async loadNow(now: number): Promise<IResult<Timetable>> {
    try {
      const value = Timetable.fromZip(await this.load());
      this.timetable = { loadedAt: now, value };
      return Result.ok(value);
    } catch (error) {
      return Result.fail(
        new TravelTimesUnavailable(error instanceof Error ? error.message : 'the timetable could not be read'),
      );
    }
  }
}

/** A moment as a timetable reads it: the local day, `YYYYMMDD`, and the seconds since its midnight, in the feed's time zone. */
function localOf(at: Date, timeZone: string): { day: string; second: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map(part => [part.type, part.value]),
  );
  return {
    day: `${parts.year}${parts.month}${parts.day}`,
    second: Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second),
  };
}
