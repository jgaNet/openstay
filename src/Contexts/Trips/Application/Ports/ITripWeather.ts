import { IResult } from '@Architecture/Domain';

/** The sky as a forecast says it, in words every client can render. */
export const WEATHER_WORDS = [
  'clear',
  'partlyCloudy',
  'cloudy',
  'fog',
  'drizzle',
  'rain',
  'freezingRain',
  'snow',
  'showers',
  'snowShowers',
  'thunderstorm',
] as const;
export type WeatherWord = (typeof WEATHER_WORDS)[number];

/**
 * A day's forecast at a place: its sky, its lowest and highest temperatures (°C), its chance of rain (%), its strongest wind (km/h),
 * and when the sun rises and sets there (HH:MM, local to the place; null where it does not, or when the forecast does not say).
 */
export interface ForecastDay {
  day: string;
  sky: WeatherWord;
  minC: number;
  maxC: number;
  rainChance: number | null;
  windKmh: number | null;
  sunrise: string | null;
  sunset: string | null;
}

/** An hour's forecast at a place, at its local time (YYYY-MM-DDTHH:MM). */
export interface ForecastHour {
  time: string;
  sky: WeatherWord;
  temperatureC: number;
  rainChance: number | null;
}

/** A place's forecast: its time zone and its offset from UTC now, then its days and its hours from today, local to the place. */
export interface TripForecast {
  timeZone: string;
  utcOffsetSeconds: number;
  days: ForecastDay[];
  hours: ForecastHour[];
}

/**
 * The weather where a trip is (ADR 188): an outside system, asked for a point and a number of days from today. Trips owns the question;
 * an adapter over a forecast answers it. A server that has none refuses WeatherNotConfigured, a forecast that fails WeatherUnavailable,
 * and the trip's « now » is answered without the weather either way.
 */
export interface ITripWeather {
  forecastAt(point: { lat: number; lng: number }, days: number): Promise<IResult<TripForecast>>;
}
