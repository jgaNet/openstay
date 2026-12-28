import { Scene, skyNow } from '@web/components/molecules/TodayWeather';
import { KIND_ICONS, kindOf } from '@web/lib/trip';
import type { Trip, TripNow } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { SKY_OF, skyPath } from '@web/lib/tripView';
import { useTrip } from '@web/stores/trip';

/** Minutes since midnight of HH:MM (or of a local date and time); null when there is none. */
const minutes = (time: string | null | undefined): number | null => {
  const m = time ? /(\d\d):(\d\d)$/.exec(time) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const hhmm = (min: number) =>
  `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

const VIEW_W = 340;
const X0 = 16;
const X1 = VIEW_W - 16;
const HORIZON = 92;
const PEAK = 18;

/**
 * The day's ribbon where the trip is, as an infographic of the day's journey: the sun's course from its rising to its setting with
 * the sun (or, by night, the moon) where it is now, the day's visits pinned on the horizon at their time, the coming hours' sky and
 * temperature with their chance of rain, and now. Its colours are the sky's, by day or night, tinted by how warm it is. Touched, a
 * visit's pin shows it in the day's programme. Nothing when Akoste has no forecast for today.
 */
export function TodayRibbon({ trip, now }: { trip: Trip; now: TripNow }) {
  const W = todayWords();
  // The visits as the day's programme reads them (the trip read whole), else as the dashboard has them.
  const whole = useTrip(state => (state.trip?.id === trip.id ? state.trip : null));
  const sky = skyNow(now);
  const day = now.weather?.days?.find(d => d.day === now.today);
  if (!sky || !day) return null;
  const rise = minutes(day.sunrise);
  const set = minutes(day.sunset);
  const at = minutes(now.localTime) ?? minutes(now.weather?.hours?.[0]?.time);
  const visits = (whole?.visits ?? trip.visits ?? [])
    .filter(v => v.day === now.today && minutes(v.time) != null)
    .sort((a, b) => minutes(a.time)! - minutes(b.time)!);
  // The span drawn: from the earliest of the sunrise, the first visit and now to the latest of the sunset, the last visit and now,
  // on whole hours, at least eight of them.
  const known = [rise, set, at, ...visits.map(v => minutes(v.time)!)].filter((m): m is number => m != null);
  let t0 = Math.floor((Math.min(...known, 8 * 60) - 30) / 60) * 60;
  // A few coming hours too, late in the day, so the evening's forecast has room.
  let t1 = Math.ceil((Math.max(...known, 18 * 60, at != null ? at + 4 * 60 : 0) + 30) / 60) * 60;
  if (t1 - t0 < 8 * 60) t1 = t0 + 8 * 60;
  t0 = Math.max(0, t0);
  t1 = Math.min(24 * 60, t1);
  const x = (min: number) => X0 + ((min - t0) / (t1 - t0)) * (X1 - X0);
  // The sun's course, a curve from its rising to its setting; where it is now on it.
  const arc = rise != null && set != null && set > rise ? { a: x(rise), b: x(set), m: (x(rise) + x(set)) / 2 } : null;
  const control = 2 * PEAK - HORIZON;
  const u = arc && at != null ? Math.min(1, Math.max(0, (at - rise!) / (set! - rise!))) : null;
  const sun =
    arc && u != null && !sky.night
      ? {
          cx: (1 - u) ** 2 * arc.a + 2 * u * (1 - u) * arc.m + u ** 2 * arc.b,
          cy: (1 - u) ** 2 * HORIZON + 2 * u * (1 - u) * control + u ** 2 * HORIZON,
        }
      : null;
  // The coming hours, one every so often so their words never touch.
  const hours = (now.weather?.hours ?? [])
    .map(h => ({ ...h, min: minutes(h.time) }))
    .filter((h): h is typeof h & { min: number } => h.min != null && h.min >= t0 && h.min <= t1);
  let last = -Infinity;
  const shown = hours.filter(h => {
    if (x(h.min) - last < 34) return false;
    last = x(h.min);
    return true;
  });
  // Visits at the same time stand side by side.
  const seen: Record<number, number> = {};
  const pins = visits.map(v => {
    const m = minutes(v.time)!;
    const k = (seen[m] = (seen[m] ?? -1) + 1);
    return { v, px: x(m) + k * 13, kind: kindOf(v) };
  });
  const show = (id: string) => {
    const li = document.querySelector<HTMLElement>(`#program [data-visit="${id}"]`);
    li?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    li?.classList.add('flash');
    window.setTimeout(() => li?.classList.remove('flash'), 1200);
  };
  const summary = [
    W.weatherAt(sky.place),
    `${sky.temp}°, ${sky.name}, ${sky.facts}`,
    rise != null ? W.sunriseAt(hhmm(rise)) : null,
    set != null ? W.sunsetAt(hhmm(set)) : null,
    visits.length ? W.ribbonVisits(visits.length) : null,
  ]
    .filter(Boolean)
    .join('. ');
  return (
    <section
      class={`today-card tt-weather tt-ribbon ${sky.classes}`}
      id="weather"
      data-mood={sky.mood}
      data-time={sky.night ? 'night' : 'day'}
      data-feel={sky.feel}
      aria-label={summary}
    >
      <Scene mood={sky.mood} night={sky.night} bodies={false} />
      <header class="tt-ribbon-head">
        <span class="tt-ribbon-where">
          <b>{sky.place}</b>
          <span>{sky.name}</span>
          <span>{sky.facts}</span>
        </span>
        <strong class="tt-weather-temp">{sky.temp}°</strong>
      </header>
      <svg class="tt-ribbon-svg" viewBox={`0 0 ${VIEW_W} 150`} aria-hidden="true">
        {/* The sun's course, dashed like a route; the part it has run, drawn. */}
        {arc && (
          <>
            <path
              class="rb-course"
              d={`M${arc.a} ${HORIZON} Q${arc.m} ${control} ${arc.b} ${HORIZON}`}
              pathLength={1}
            />
            {u != null && (
              <path
                class="rb-run"
                d={`M${arc.a} ${HORIZON} Q${arc.m} ${control} ${arc.b} ${HORIZON}`}
                pathLength={1}
                style={{ strokeDasharray: `${u} 1` }}
              />
            )}
            <text class="rb-sun-time" x={arc.a} y={HORIZON + 13} text-anchor="middle">
              ↑ {hhmm(rise!)}
            </text>
            <text class="rb-sun-time" x={arc.b} y={HORIZON + 13} text-anchor="middle">
              ↓ {hhmm(set!)}
            </text>
          </>
        )}
        {sun && (
          <g class="rb-sun" transform={`translate(${sun.cx} ${sun.cy})`}>
            <circle r="13" class="rb-sun-glow" />
            <circle r="8" class="rb-sun-disc" />
          </g>
        )}
        {sky.night && at != null && at >= t0 && at <= t1 && (
          <g class="rb-moon" transform={`translate(${x(at)} ${PEAK + 18})`}>
            <circle r="10" class="rb-moon-disc" />
            <circle r="9" cx="5" cy="-3" class="rb-moon-shade" />
          </g>
        )}
        {/* The horizon, a road the day runs along. */}
        <line class="rb-horizon" x1={X0} x2={X1} y1={HORIZON} y2={HORIZON} />
        {/* Now. */}
        {at != null && at >= t0 && at <= t1 && (
          <g class="rb-now">
            <line x1={x(at)} x2={x(at)} y1={PEAK - 6} y2={146} />
            <text x={x(at)} y={PEAK - 8} text-anchor="middle">
              {W.ribbonNow}
            </text>
          </g>
        )}
        {/* The day's visits, pinned at their time. */}
        {pins.map(({ v, px, kind }) => (
          <g
            key={v.id}
            class={`rb-pin k-${kind}`}
            data-pin={v.id}
            transform={`translate(${px} ${HORIZON})`}
            onClick={() => show(v.id)}
          >
            <title>{`${v.time} · ${v.title}`}</title>
            <path d="M0 0c-5-6-8-9.5-8-13.5a8 8 0 0 1 16 0c0 4-3 7.5-8 13.5Z" />
            <svg x="-5" y="-19" width="10" height="10" viewBox="0 0 24 24">
              <path d={KIND_ICONS[kind] ?? KIND_ICONS.other} />
            </svg>
          </g>
        ))}
        {/* The coming hours: the sky, the temperature, the chance of rain. */}
        {shown.map(h => (
          <g key={h.time} class="rb-hour" transform={`translate(${x(h.min)} 0)`}>
            <svg x="-7" y={HORIZON + 18} width="14" height="14" viewBox="0 0 24 24">
              <path d={skyPath(SKY_OF[h.sky])} />
            </svg>
            <text class="rb-temp" y={HORIZON + 46} text-anchor="middle">
              {Math.round(h.temperatureC)}°
            </text>
            <text class="rb-hour-time" y={HORIZON + 58} text-anchor="middle">
              {hhmm(h.min)}
            </text>
            {h.rainChance != null && h.rainChance > 0 && (
              <rect class="rb-rain" x="-9" y={HORIZON + 61} width={(18 * h.rainChance) / 100} height="2.5" rx="1.2" />
            )}
          </g>
        ))}
      </svg>
    </section>
  );
}
