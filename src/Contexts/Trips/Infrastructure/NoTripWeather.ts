import { IResult, Result } from '@Architecture/Domain';

import { ITripWeather, TripForecast } from '@Contexts/Trips/Application/Ports/ITripWeather';
import { WeatherNotConfigured } from '@Contexts/Trips/Domain/Trip/TripExceptions';

/** No weather forecast configured (`WEATHER_FORECAST_URL` unset, ADR 188): every forecast is refused WeatherNotConfigured. */
export class NoTripWeather implements ITripWeather {
  async forecastAt(): Promise<IResult<TripForecast>> {
    return Result.fail(new WeatherNotConfigured());
  }
}
