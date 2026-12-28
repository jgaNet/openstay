import { skyName } from '@web/components/molecules/ProposalSky';
import { words } from '@web/lib/akoste';
import type { TripNow } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { SKY_OF } from '@web/lib/tripView';

/** HH:MM of a time Akoste answers either as HH:MM or as a local date and time. */
const clock = (time: string | null | undefined): string | null =>
  time && /\d\d:\d\d$/.test(time) ? time.slice(-5) : null;

/** A cloud, drawn once and drifted by the page's styles. */
const CLOUD = 'M7 18h10.5a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.6 10.1 4 4 0 0 0 7 18Z';

/**
 * The scene behind the weather: what the sky does where the trip is, by day or by night — the sun and its rays, or the moon and
 * its stars; clouds passing; rain, snow or a flash of lightning falling. Drawn only, said by the words beside it.
 */
export function Scene({ mood, night, bodies = true }: { mood: string; night: boolean; bodies?: boolean }) {
  const clouds = !bodies ? 0 : mood === 'partly' ? 1 : mood === 'sun' ? 0 : 2;
  const veiled = mood === 'cloud' || mood === 'fog' || mood === 'rain' || mood === 'snow' || mood === 'storm';
  return (
    <span class="wx-scene" aria-hidden="true">
      {night && (mood === 'sun' || mood === 'partly') && (
        <span class="wx-stars">
          {Array.from({ length: 7 }, (_, i) => (
            <i key={i} />
          ))}
        </span>
      )}
      {bodies && !veiled && <span class={night ? 'wx-moon' : 'wx-sun'} />}
      {Array.from({ length: clouds }, (_, i) => (
        <svg key={i} class={`wx-cloud c${i + 1}`} viewBox="0 0 24 24">
          <path d={CLOUD} />
        </svg>
      ))}
      {mood === 'fog' && (
        <span class="wx-fog">
          <i />
          <i />
          <i />
        </span>
      )}
      {(mood === 'rain' || mood === 'storm') && (
        <span class="wx-drops">
          {Array.from({ length: 9 }, (_, i) => (
            <i key={i} />
          ))}
        </span>
      )}
      {mood === 'snow' && (
        <span class="wx-flakes">
          {Array.from({ length: 8 }, (_, i) => (
            <i key={i} />
          ))}
        </span>
      )}
      {mood === 'storm' && <span class="wx-bolt" />}
    </span>
  );
}

/** Today's sky where the trip is, as the page draws it: nothing when Akoste has no forecast for today. */
export type SkyNow = {
  place: string;
  mood: string;
  night: boolean;
  feel: 'freezing' | 'cold' | 'mild' | 'warm' | 'hot';
  temp: number;
  /** The sky in words (a clear night is a starry night), the day's low and high with the chance of rain, the next turn of the sun. */
  name: string;
  facts: string;
  next: string | null;
  /** The light of the moment there: dawn (the first hour of sun), day, dusk (its last hour) or night. */
  daypart: 'dawn' | 'day' | 'dusk' | 'night';
  /** A sentence for the day, from the sky, the hour and how warm it is. */
  line: string;
  /** The classes the scene's colours and motion are drawn from. */
  classes: string;
};

export function skyNow(now: TripNow): SkyNow | null {
  const W = todayWords();
  const locale = words().locale;
  const day = now.weather?.days?.find(d => d.day === now.today);
  if (!day || !now.weather) return null;
  const hour = now.weather.hours?.[0];
  const sky = (hour || day).sky;
  const temp = Math.round(hour ? hour.temperatureC : day.maxC);
  const rain = hour?.rainChance ?? day.rainChance;
  const mood = SKY_OF[sky] ?? 'cloud';
  // How it feels: below freezing, cold, mild, warm or hot; the scene takes its tint from it.
  const feel = temp <= 0 ? 'freezing' : temp < 10 ? 'cold' : temp < 20 ? 'mild' : temp < 28 ? 'warm' : 'hot';
  // Night where the trip is: before the sun rises or once it has set; with no time or no sun known, day.
  const at = clock(now.localTime) ?? clock(hour?.time);
  const rise = clock(day.sunrise);
  const set = clock(day.sunset);
  const night = !!at && ((!!rise && at < rise) || (!!set && at >= set));
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const daypart = night
    ? 'night'
    : at && rise && mins(at) - mins(rise) < 75
      ? 'dawn'
      : at && set && mins(set) - mins(at) <= 75
        ? 'dusk'
        : 'day';
  // The next turn of the sun: its setting by day; by night its rising (today's, near enough tomorrow's after sunset).
  const next = night ? (rise ? W.sunriseAt(rise) : null) : set ? W.sunsetAt(set) : null;
  return {
    place: now.weather.place,
    mood,
    night,
    feel,
    temp,
    name: night && mood === 'sun' ? W.clearNight : skyName(sky, locale),
    facts:
      W.weatherRange(Math.round(day.minC), Math.round(day.maxC)) + (rain != null ? ` · ${W.weatherRain(rain)}` : ''),
    next,
    daypart,
    line: W.skyLine({ mood, night, feel, place: now.weather.place }),
    classes: `sky-${mood} ${night ? 'is-night' : 'is-day'} is-${daypart} feel-${feel}`,
  };
}

/**
 * Today's weather where the trip is, as a small scene: its colours and what moves in it follow the sky now (or the day's) and
 * whether the sun is up there; the temperature, the sky, the day's low and high, the chance of rain, and the next sunset or
 * sunrise. Nothing when Akoste has no forecast for today: a forecast missing is not said to be fine.
 */
export function TodayWeather({ now }: { now: TripNow }) {
  const W = todayWords();
  const sky = skyNow(now);
  if (!sky) return null;
  return (
    <section
      class={`today-card tt-weather ${sky.classes}`}
      id="weather"
      data-mood={sky.mood}
      data-time={sky.night ? 'night' : 'day'}
      data-feel={sky.feel}
      aria-label={W.weatherAt(sky.place)}
    >
      <Scene mood={sky.mood} night={sky.night} />
      <span class="tt-weather-place">
        {sky.place}
        {sky.next ? <span class="tt-weather-sun"> · {sky.next}</span> : null}
      </span>
      <span class="tt-weather-now">
        <strong class="tt-weather-temp">{sky.temp}°</strong>
        <span class="tt-weather-sky">
          <b>{sky.name}</b>
          <span>{sky.facts}</span>
        </span>
      </span>
    </section>
  );
}
