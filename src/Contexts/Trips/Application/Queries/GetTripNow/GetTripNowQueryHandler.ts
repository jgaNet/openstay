import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripBookings, TripBooking } from '@Contexts/Trips/Application/Ports/ITripBookings';
import { ITripWeather, TripForecast } from '@Contexts/Trips/Application/Ports/ITripWeather';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { TripSnapshot, TripStage } from '@Contexts/Trips/Domain/Trip/DTOs';
import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { TripNowView, TripStageView, TripWeatherView } from '@Contexts/Trips/Domain/Trip/ReadModels';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import {
  phaseOf,
  problemsFrom,
  stageAfter,
  stageLeftOn,
  stageOfNight,
  visitsOn,
} from '@Contexts/Trips/Domain/Trip/TripNow';
import { addDays, daysBetween } from '@Contexts/Trips/Domain/Trip/TripRules';

export type GetTripNowQuery = { id: string };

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
 */
export class GetTripNowQueryHandler extends QueryHandler<ITripQueries, GetTripNowQuery, IResult<TripNowView>> {
  constructor(
    queries: ITripQueries,
    private readonly bookings: ITripBookings,
    private readonly weather: ITripWeather,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ id }: GetTripNowQuery, context: ExecutionContext): Promise<IResult<TripNowView>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);

    const trip = await this.queries.findRecord(id);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());
    if (!trip.members.some(m => m.accountId === caller.data.value)) return Result.fail(new NotATripMember());

    const bookingIds = trip.stages.map(s => s.bookingId).filter((b): b is string => b !== null);
    const bookings: Map<string, TripBooking> = bookingIds.length
      ? await this.bookings.findBookings(bookingIds)
      : new Map();

    const now = this.clock();
    const utcDay = now.toISOString().slice(0, 10);
    const sky = await this.#forecast(trip, utcDay);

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
      };
    }

    const tonight = stageOfNight(trip.stages, today);
    return Result.ok({
      trip: { id: trip.id, name: trip.name, from: trip.from, to: trip.to },
      today,
      localTime: local ? local.slice(11, 16) : null,
      timeZone: 'forecast' in sky ? sky.forecast.timeZone : null,
      phase: phaseOf(trip, today),
      stage: view(tonight),
      nextStage: view(stageAfter(trip.stages, today)),
      leaving: view(stageLeftOn(trip.stages, today)),
      visits: visitsOn(trip.visits, today),
      weather,
      weatherMissing: 'missing' in sky ? sky.missing : null,
      problems: problemsFrom(trip, today, bookingId => bookings.get(bookingId)?.status ?? null),
    });
  }

  /** The forecast where the trip is on a day, with the place it is for, or the name of what kept it from being read. */
  async #forecast(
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
