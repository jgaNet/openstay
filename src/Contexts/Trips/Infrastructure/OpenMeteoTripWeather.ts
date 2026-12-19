import { IResult, Result } from '@Architecture/Domain';

import {
  ForecastDay,
  ForecastHour,
  ITripWeather,
  TripForecast,
  WeatherWord,
} from '@Contexts/Trips/Application/Ports/ITripWeather';
import { WeatherUnavailable } from '@Contexts/Trips/Domain/Trip/TripExceptions';

/** How long the forecast has to answer, in milliseconds. */
export const WEATHER_TIMEOUT_MS = 5_000;

/** The most days a forecast is asked for. */
const MAX_DAYS = 7;

/** The sky a WMO weather code says, as Open-Meteo gives it. */
export function skyOf(code: number): WeatherWord {
  if (code <= 1) return 'clear';
  if (code === 2) return 'partlyCloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 55) return 'drizzle';
  if (code === 56 || code === 57 || code === 66 || code === 67) return 'freezingRain';
  if (code >= 61 && code <= 65) return 'rain';
  if (code >= 71 && code <= 77) return 'snow';
  if (code === 85 || code === 86) return 'snowShowers';
  if (code >= 80 && code <= 82) return 'showers';
  if (code >= 95) return 'thunderstorm';
  return 'cloudy';
}

type Answer = {
  timezone?: unknown;
  utc_offset_seconds?: unknown;
  daily?: Record<string, unknown[]>;
  hourly?: Record<string, unknown[]>;
};

/** The local time of a moment the forecast gives (YYYY-MM-DDTHH:MM), as HH:MM; null for anything else. */
const clockOf = (value: unknown): string | null =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) ? value.slice(11, 16) : null;

const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/**
 * The weather from an Open-Meteo forecast (ADR 188), at the address configured (`WEATHER_FORECAST_URL`: its public API, its customer
 * API with the key `WEATHER_FORECAST_API_KEY`, or a server of one's own): the place's days and hours in its own time zone, asked with a
 * timeout. A forecast that does not answer, or answers what
 * it is not read as, is WeatherUnavailable.
 */
export class OpenMeteoTripWeather implements ITripWeather {
  constructor(
    private readonly url: string,
    private readonly apiKey?: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async forecastAt(point: { lat: number; lng: number }, days: number): Promise<IResult<TripForecast>> {
    const query = new URLSearchParams({
      latitude: point.lat.toFixed(4),
      longitude: point.lng.toFixed(4),
      timezone: 'auto',
      forecast_days: String(Math.min(Math.max(Math.round(days), 1), MAX_DAYS)),
      daily:
        'weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max,wind_speed_10m_max,sunrise,sunset',
      hourly: 'weather_code,temperature_2m,precipitation_probability',
      ...(this.apiKey ? { apikey: this.apiKey } : {}),
    });
    let answer: Answer;
    try {
      const response = await this.fetcher(`${this.url}?${query}`, { signal: AbortSignal.timeout(WEATHER_TIMEOUT_MS) });
      if (!response.ok) return Result.fail(new WeatherUnavailable(`the forecast answered ${response.status}`));
      answer = (await response.json()) as Answer;
    } catch (error) {
      return Result.fail(new WeatherUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
    const offset = number(answer.utc_offset_seconds);
    const daily = answer.daily ?? {};
    const hourly = answer.hourly ?? {};
    if (
      typeof answer.timezone !== 'string' ||
      offset === null ||
      !Array.isArray(daily.time) ||
      !Array.isArray(hourly.time)
    ) {
      return Result.fail(new WeatherUnavailable('the forecast is not read as one'));
    }
    const forecastDays: ForecastDay[] = [];
    daily.time.forEach((day, i) => {
      const code = number(daily.weather_code?.[i]);
      const minC = number(daily.temperature_2m_min?.[i]);
      const maxC = number(daily.temperature_2m_max?.[i]);
      if (typeof day !== 'string' || code === null || minC === null || maxC === null) return;
      forecastDays.push({
        day,
        sky: skyOf(code),
        minC,
        maxC,
        rainChance: number(daily.precipitation_probability_max?.[i]),
        windKmh: number(daily.wind_speed_10m_max?.[i]),
        sunrise: clockOf(daily.sunrise?.[i]),
        sunset: clockOf(daily.sunset?.[i]),
      });
    });
    const forecastHours: ForecastHour[] = [];
    hourly.time.forEach((time, i) => {
      const code = number(hourly.weather_code?.[i]);
      const temperatureC = number(hourly.temperature_2m?.[i]);
      if (typeof time !== 'string' || code === null || temperatureC === null) return;
      forecastHours.push({
        time,
        sky: skyOf(code),
        temperatureC,
        rainChance: number(hourly.precipitation_probability?.[i]),
      });
    });
    return Result.ok({ timeZone: answer.timezone, utcOffsetSeconds: offset, days: forecastDays, hours: forecastHours });
  }
}
