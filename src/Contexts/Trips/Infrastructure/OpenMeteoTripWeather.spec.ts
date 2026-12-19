import { OpenMeteoTripWeather, skyOf } from './OpenMeteoTripWeather';

/** The weather from an Open-Meteo forecast (ADR 188): its days and hours read in words, a failure WeatherUnavailable. */
const answering =
  (status: number, body: unknown, urls: string[] = []): typeof fetch =>
  async input => {
    urls.push(String(input));
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };

const FORECAST = {
  timezone: 'Europe/Paris',
  utc_offset_seconds: 3600,
  daily: {
    time: ['2027-07-01', '2027-07-02'],
    weather_code: [95, 3],
    temperature_2m_min: [14, 12],
    temperature_2m_max: [27, null],
    precipitation_probability_max: [70, null],
    wind_speed_10m_max: [30, 12],
    sunrise: ['2027-07-01T05:58', '2027-07-02T05:59'],
    sunset: ['2027-07-01T21:31', null],
  },
  hourly: {
    time: ['2027-07-01T10:00', '2027-07-01T11:00'],
    weather_code: [80, 45],
    temperature_2m: [21.5, 22],
    precipitation_probability: [60, null],
  },
};

describe('OpenMeteoTripWeather', () => {
  it('reads a forecast in words, in the place’s time zone, and skips what it cannot read', async () => {
    const urls: string[] = [];
    const weather = new OpenMeteoTripWeather(
      'https://forecast.example/v1/forecast',
      'k-1',
      answering(200, FORECAST, urls),
    );
    const read = await weather.forecastAt({ lat: 45.899, lng: 6.129 }, 12);
    expect(read.data).toEqual({
      timeZone: 'Europe/Paris',
      utcOffsetSeconds: 3600,
      days: [
        {
          day: '2027-07-01',
          sky: 'thunderstorm',
          minC: 14,
          maxC: 27,
          rainChance: 70,
          windKmh: 30,
          sunrise: '05:58',
          sunset: '21:31',
        },
      ],
      hours: [
        { time: '2027-07-01T10:00', sky: 'showers', temperatureC: 21.5, rainChance: 60 },
        { time: '2027-07-01T11:00', sky: 'fog', temperatureC: 22, rainChance: null },
      ],
    });
    const asked = new URL(urls[0]);
    expect(asked.origin + asked.pathname).toBe('https://forecast.example/v1/forecast');
    expect(Object.fromEntries(asked.searchParams)).toMatchObject({
      latitude: '45.8990',
      longitude: '6.1290',
      timezone: 'auto',
      forecast_days: '7',
      apikey: 'k-1',
    });
  });

  it('is WeatherUnavailable when the forecast fails, answers an error, or answers what it is not read as', async () => {
    const failing: typeof fetch = async () => {
      throw new Error('timeout');
    };
    const point = { lat: 1, lng: 2 };
    for (const fetcher of [failing, answering(503, {}), answering(200, { daily: {} })]) {
      const read = await new OpenMeteoTripWeather('https://f.example', undefined, fetcher).forecastAt(point, 1);
      expect(read.error?.type).toBe('WeatherUnavailable');
    }
  });

  it('says the sky of each WMO code in a word', () => {
    expect([0, 1, 2, 3, 45, 51, 56, 61, 66, 71, 80, 85, 95].map(skyOf)).toEqual([
      'clear',
      'clear',
      'partlyCloudy',
      'cloudy',
      'fog',
      'drizzle',
      'freezingRain',
      'rain',
      'freezingRain',
      'snow',
      'showers',
      'snowShowers',
      'thunderstorm',
    ]);
  });
});
