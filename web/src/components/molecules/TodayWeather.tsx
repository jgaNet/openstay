import { IconSvg } from '@web/components/atoms/IconSvg';
import { skyName } from '@web/components/molecules/ProposalSky';
import { words } from '@web/lib/akoste';
import type { TripNow } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { SKY_OF, skyPath } from '@web/lib/tripView';

/**
 * Today's weather where the trip is, in a small band: the sky now (or the day's), its temperature, the day's low and high, the
 * chance of rain. Nothing when Akoste has no forecast for today: a forecast missing is not said to be fine.
 */
export function TodayWeather({ now }: { now: TripNow }) {
  const W = todayWords();
  const locale = words().locale;
  const day = now.weather?.days?.find(d => d.day === now.today);
  if (!day) return null;
  const hour = now.weather?.hours?.[0];
  const sky = (hour || day).sky;
  const temp = Math.round(hour ? hour.temperatureC : day.maxC);
  const rain = hour?.rainChance ?? day.rainChance;
  return (
    <section class="today-card tt-weather" id="weather" aria-label={W.weatherAt(now.weather!.place)}>
      <span class="tt-weather-icon" aria-hidden="true">
        <IconSvg path={skyPath(SKY_OF[sky])} />
      </span>
      <strong class="tt-weather-temp">{temp} °C</strong>
      <span class="tt-weather-sky">
        {skyName(sky, locale)}
        <span class="muted">
          {W.weatherRange(Math.round(day.minC), Math.round(day.maxC))}
          {rain != null ? ` · ${W.weatherRain(rain)}` : ''}
        </span>
      </span>
      <span class="tt-weather-place muted">{now.weather!.place}</span>
    </section>
  );
}
