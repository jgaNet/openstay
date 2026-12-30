import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripBookings, TripBooking } from '@Contexts/Trips/Application/Ports/ITripBookings';
import { ITripWeather, TripForecast } from '@Contexts/Trips/Application/Ports/ITripWeather';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { TripSnapshot, TripStage } from '@Contexts/Trips/Domain/Trip/DTOs';
import { IGuideProgressQueries } from '@Contexts/Trips/Domain/GuideProgress/Ports/IGuideProgressQueries';
import { IVisitGuideQueries } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideQueries';
import { withGuides } from '@Contexts/Trips/Application/Queries/GetTrip/GetTripQueryHandler';
import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { TripNowView, TripStageView, TripWeatherView } from '@Contexts/Trips/Domain/Trip/ReadModels';
import { AsOfForTestersOnly, InvalidAsOf, NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { ITripTesters } from '@Contexts/Trips/Application/Ports/ITripTesters';
import {
  phaseOf,
  problemsFrom,
  stageAfter,
  stageLeftOn,
  stageOfNight,
  visitsOn,
} from '@Contexts/Trips/Domain/Trip/TripNow';
import { addDays, daysBetween } from '@Contexts/Trips/Domain/Trip/TripRules';

/** A trip's « now »; `asOf`, for a test account only, the day (YYYY-MM-DD) or the time (YYYY-MM-DDTHH:MM, UTC) to read it on. */
export type GetTripNowQuery = { id: string; asOf?: string };

/** The moment a day asked stands for: its time when given, else noon UTC; null when it is neither. */
export function momentOf(asOf: string): Date | null {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asOf);
  const time = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z?$/.test(asOf);
  if (!day && !time) return null;
  const at = new Date(day ? `${asOf}T12:00:00Z` : asOf.endsWith('Z') ? asOf : `${asOf}Z`);
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== asOf.slice(0, 10)) return null;
  return at;
}

/** The days ahead a forecast is read for, from today: a trip that starts later is answered without the weather. */
export const FORECAST_DAYS = 7;

/** The hours ahead the weather is answered for, from the local hour. */
const NEXT_HOURS = 12;

const located = (place: { lat: number | null; lng: number | null } | null | undefined) =>
  place && place.lat !== null && place.lng !== null ? { lat: place.lat, lng: place.lng } : null;

/**
 * A trip now (the trips storm, ADR 188), as a member asks what to do: the day from the one clock, where it falls in the trip, tonight's
 * stage and the next, the day's visits, what is left to settle from that day on, and the weather where the trip is that day — read from
 * the forecast at the stage's point, or the first of the day's visits with one, or the next stage's, during the trip or in the week
 * before it. The forecast also gives the place's time zone: the day is then the place's own, and its local time is answered. A forecast
 * that is not configured, fails or has no point to read is not a refusal: the trip is answered without it, with the rule's name.
 * A test account may read it on another day (`asOf`, ADR 230): the weather is then missing (`SimulatedDay`), never simulated; anyone
 * else asking for another day is refused AsOfForTestersOnly.
 */
export class GetTripNowQueryHandler extends QueryHandler<ITripQueries, GetTripNowQuery, IResult<TripNowView>> {
  constructor(
    queries: ITripQueries,
    private readonly guides: IVisitGuideQueries,
    private readonly progress: IGuideProgressQueries,
    private readonly bookings: ITripBookings,
    private readonly weather: ITripWeather,
    private readonly clock: Clock,
    private readonly testers: ITripTesters = { isTester: async () => false },
  ) {
    super(queries);
  }

  async execute({ id, asOf }: GetTripNowQuery, context: ExecutionContext): Promise<IResult<TripNowView>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    // Another day than Akoste's today, for a test account only (ADR 230): the forecast is then never read, nor made up.
    let asked: Date | null = null;
    if (asOf !== undefined) {
      if (!(await this.testers.isTester(caller.data.value))) return Result.fail(new AsOfForTestersOnly());
      asked = momentOf(asOf);
      if (!asked) return Result.fail(new InvalidAsOf(asOf));
    }

    const trip = await this.queries.findRecord(id);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());
    if (!trip.members.some(m => m.accountId === caller.data.value)) return Result.fail(new NotATripMember());

    const bookingIds = trip.stages.map(s => s.bookingId).filter((b): b is string => b !== null);
    const bookings: Map<string, TripBooking> = bookingIds.length
      ? await this.bookings.findBookings(bookingIds)
      : new Map();

    const now = asked ?? this.clock();
    const utcDay = now.toISOString().slice(0, 10);
    const sky: Awaited<ReturnType<typeof this.forecastOf>> = asked
      ? { missing: 'SimulatedDay' }
      : await this.forecastOf(trip, utcDay);

    // The place's own day and time, when the forecast gives its offset; Akoste's day otherwise.
    const local =
      'forecast' in sky ? new Date(now.getTime() + sky.forecast.utcOffsetSeconds * 1000).toISOString() : null;
    const today = local ? local.slice(0, 10) : utcDay;

    const view = (stage: TripStage | null): TripStageView | null => {
      if (!stage) return null;
      const booking = stage.bookingId ? bookings.get(stage.bookingId) : undefined;
      return {
        id: stage.id,
        place: stage.place,
        checkIn: stage.checkIn,
        checkOut: stage.checkOut,
        nights: daysBetween(stage.checkIn, stage.checkOut),
        addedBy: stage.addedBy,
        bookedElsewhere: stage.bookedElsewhere,
        guide: stage.guide ?? null,
        booking: stage.bookingId
          ? {
              id: stage.bookingId,
              status: booking?.status ?? null,
              cancelled: stage.bookingCancelled,
              listingId: booking?.listingId ?? null,
              listingTitle: booking?.listingTitle ?? null,
            }
          : null,
      };
    };

    let weather: TripWeatherView | null = null;
    if ('forecast' in sky && local) {
      const hour = local.slice(0, 13);
      weather = {
        place: sky.place,
        timeZone: sky.forecast.timeZone,
        days: sky.forecast.days.filter(day => day.day >= today && day.day <= trip.to),
        hours: sky.forecast.hours.filter(each => each.time.slice(0, 13) >= hour).slice(0, NEXT_HOURS),
        stages: await this.stagesAhead(trip, today),
      };
    }

    const tonight = stageOfNight(trip.stages, today);
    return Result.ok({
      trip: { id: trip.id, name: trip.name, from: trip.from, to: trip.to },
      today,
      localTime: local ? local.slice(11, 16) : asOf?.includes('T') ? now.toISOString().slice(11, 16) : null,
      timeZone: 'forecast' in sky ? sky.forecast.timeZone : null,
      phase: phaseOf(trip, today),
      stage: view(tonight),
      nextStage: view(stageAfter(trip.stages, today)),
      leaving: view(stageLeftOn(trip.stages, today)),
      visits: withGuides(
        visitsOn(trip.visits, today),
        await this.guides.summariesOfTrip(trip.id),
        await this.progress.ofTrip(trip.id, caller.data.value),
      ),
      weather,
      weatherMissing: 'missing' in sky ? sky.missing : null,
      problems: problemsFrom(trip, today, bookingId => bookings.get(bookingId)?.status ?? null),
    });
  }

  /** The forecast of each next stage the forecast reaches, at its own place, on its own days (its arrival to its last night). */
  private async stagesAhead(trip: TripSnapshot, today: string): Promise<TripWeatherView['stages']> {
    const last = addDays(today, FORECAST_DAYS - 1);
    const ahead = trip.stages
      .filter(stage => stage.checkIn > today && stage.checkIn <= last)
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn));
    const read: (TripWeatherView['stages'][number] | null)[] = await Promise.all(
      ahead.map(async (stage): Promise<TripWeatherView['stages'][number] | null> => {
        const point = located(stage.place);
        if (!point) return null;
        const forecast = await this.weather.forecastAt(
          { lat: point.lat, lng: point.lng },
          Math.min(FORECAST_DAYS, daysBetween(today, stage.checkOut) + 1),
        );
        if (forecast.isFailure()) return null;
        return {
          stageId: stage.id,
          place: stage.place.name,
          days: forecast.data.days.filter(day => day.day >= stage.checkIn && day.day < stage.checkOut),
        };
      }),
    );
    return read.filter((each): each is TripWeatherView['stages'][number] => each !== null);
  }

  /** The forecast where the trip is on a day, with the place it is for, or the name of what kept it from being read. */
  private async forecastOf(
    trip: TripSnapshot,
    day: string,
  ): Promise<{ forecast: TripForecast; place: string } | { missing: string }> {
    if (day > trip.to) return { missing: 'TripOver' };
    if (trip.from > addDays(day, FORECAST_DAYS - 1)) return { missing: 'TooFarAhead' };
    const from = day < trip.from ? trip.from : day;
    const tonight = stageOfNight(trip.stages, from);
    const visit = visitsOn(trip.visits, from).find(each => located(each.place));
    const next = stageAfter(trip.stages, from);
    const candidates = [tonight?.place, visit?.place, next?.place].filter(
      (place): place is { name: string; lat: number; lng: number } => located(place) !== null,
    );
    const place = candidates[0];
    if (!place) return { missing: 'PlaceNotLocated' };
    const forecast = await this.weather.forecastAt(
      { lat: place.lat, lng: place.lng },
      Math.min(FORECAST_DAYS, daysBetween(day, trip.to) + 1),
    );
    if (forecast.isFailure()) return { missing: forecast.error.type };
    return { forecast: forecast.data, place: place.name };
  }
}
