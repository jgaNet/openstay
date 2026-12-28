import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useEffect, useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { Scene, skyNow } from '@web/components/molecules/TodayWeather';
import { useWholeTrip } from '@web/components/organisms/TodayProgram';
import { TripVisitItem } from '@web/components/organisms/TripVisitItem';
import { KIND_ICONS, kindOf } from '@web/lib/trip';
import type { Stage, TodoItem, Trip, TripNow } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { SKY_OF, skyPath } from '@web/lib/tripView';
import { useTravellerToday } from '@web/stores/travellerToday';

const ICONS = {
  due: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  stay: 'M3 10.5 12 4l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z',
  outings: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z',
};

const minutesOf = (time: string | null | undefined): number | null => {
  const m = time ? /(\d\d):(\d\d)(?::\d\d)?$/.exec(time) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const hhmm = (m: number) => {
  const t = Math.max(0, Math.min(24 * 60 - 1, Math.round(m)));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

/** A number in [0, 1) drawn from a word, the same each time: the path's turns are free-looking but do not move between visits. */
const drawn = (word: string, salt = 0) => {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
};

type When = 'done' | 'now' | 'next' | 'later' | 'day' | 'info';
type Step = {
  id: string;
  at: number;
  when: When;
  icon: string;
  kind: string;
  time: string | null;
  title: string;
  line?: string | null;
  body: ComponentChildren;
};

/** The light of a moment where the trip is: night, dawn (the sun just up), dusk (the sun about to set) or day. */
export function daypartAt(at: number, rise: number | null, set: number | null): 'night' | 'dawn' | 'day' | 'dusk' {
  if ((rise != null && at < rise) || (set != null && at >= set)) return 'night';
  if (rise != null && at - rise < 75) return 'dawn';
  if (set != null && set - at <= 75) return 'dusk';
  return 'day';
}

/**
 * The day's thread on a phone: a winding dashed path, the day's steps on it as round buttons in their order — what is due first,
 * the day's visits by their time, the stay, ideas around, the trip after — each past one validated on the path (a check, the path
 * walked up to it drawn whole), the one under way pulsing, the next one marked; touched, a step opens on all it holds. Behind it the
 * sky of the day where the trip is: scrolling down the path walks through the day, and the light, the sun or the moon and the
 * weather follow the hour of the step in view; a small clock says which.
 */
export function TodayThread({
  trip,
  now,
  due,
  arrival,
  focus,
  sky: skyCard,
  dueCard,
  arrivalCard,
  outingsCard,
  end,
}: {
  trip: Trip;
  now: TripNow;
  due: TodoItem | null;
  arrival: Stage | null;
  focus: Stage | null;
  sky: ComponentChildren;
  dueCard: ComponentChildren;
  arrivalCard: ComponentChildren;
  outingsCard: ComponentChildren;
  end: ComponentChildren;
}) {
  const W = todayWords();
  const day = now.today;
  const during = day >= trip.from && day <= trip.to;
  const whole = useWholeTrip(trip, during);
  const sky = skyNow(now);
  const today = now.weather?.days?.find(d => d.day === day);
  const rise = minutesOf(today?.sunrise);
  const set = minutesOf(today?.sunset);
  const at = minutesOf(now.localTime) ?? 12 * 60;
  const [open, setOpen] = useState<string | null>(null);
  const [skyOpen, setSkyOpen] = useState(false);

  // The steps in the order of the day.
  const visits = during
    ? (whole?.visits ?? [])
        .filter(v => v.day === day)
        .sort((a, b) => (a.time ?? '00:00').localeCompare(b.time ?? '00:00') || a.title.localeCompare(b.title))
    : [];
  const morning = Math.min(rise ?? 8 * 60, 8 * 60);
  const steps: Step[] = [];
  if (due) {
    const title =
      due.kind === 'pay'
        ? W.payTitle(due.title)
        : W.sleepTitle(trip.stages.find(s => s.id === due.stageId)?.place.name ?? '');
    steps.push({
      id: 'due',
      at: Math.min(at, morning),
      when: 'info',
      icon: ICONS.due,
      kind: 'due',
      time: null,
      title,
      line: W.due,
      body: dueCard,
    });
  }
  let nextSeen = false;
  for (const v of visits) {
    const start = minutesOf(v.time);
    let when: When = 'later';
    if (start == null) when = 'day';
    else if (start + (v.duration ?? 60) <= at) when = 'done';
    else if (start <= at) when = 'now';
    else if (!nextSeen) {
      nextSeen = true;
      when = 'next';
    }
    const kind = kindOf(v);
    steps.push({
      id: `visit:${v.id}`,
      at: start ?? morning,
      when,
      icon: KIND_ICONS[kind],
      kind,
      time: v.time ?? W.allDayShort,
      title: v.title,
      line: v.place?.name ?? null,
      body: (
        <ul class="trip-visits">
          <TripVisitItem visit={v} when={when} />
        </ul>
      ),
    });
  }
  if (arrival && arrivalCard) {
    const atStay = arrival.checkIn === day ? 16 * 60 : Math.max(...steps.map(s => s.at), 18 * 60);
    steps.push({
      id: 'stay',
      at: atStay + 1,
      when: 'info',
      icon: ICONS.stay,
      kind: 'stay',
      time: null,
      title: W.arrivalTitle(arrival.place.name),
      line: arrival.booking?.listingTitle ?? null,
      body: arrivalCard,
    });
  }
  if (focus && outingsCard)
    steps.push({
      id: 'outings',
      at: Math.max(...steps.map(s => s.at), 18 * 60) + 2,
      when: 'info',
      icon: ICONS.outings,
      kind: 'outings',
      time: null,
      title: W.outingsTitle(focus.place.name),
      line: W.outingsLine,
      body: outingsCard,
    });
  steps.sort((a, b) => a.at - b.at || (a.id === 'due' ? -1 : b.id === 'due' ? 1 : 0));
  const tail = Math.max(...steps.map(s => s.at), 21 * 60, (set ?? 0) + 60);

  // The winding path through the buttons, measured once laid out.
  const box = useRef<HTMLDivElement>(null);
  const [path, setPath] = useState<{ d: string; walked: string; h: number; w: number }>({
    d: '',
    walked: '',
    h: 0,
    w: 0,
  });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const draw = () => {
      const r = el.getBoundingClientRect();
      const pts = [...el.querySelectorAll<HTMLElement>('.tt-step-dot')].map(dot => {
        const d = dot.getBoundingClientRect();
        return {
          x: d.left - r.left + d.width / 2,
          y: d.top - r.top + d.height / 2,
          done: dot.closest('[data-when]')?.getAttribute('data-when'),
        };
      });
      if (!pts.length) return setPath({ d: '', walked: '', h: r.height, w: r.width });
      const all = [{ x: r.width / 2, y: 0, done: 'done' }, ...pts, { x: r.width / 2, y: r.height, done: null }];
      // Each turn its own: how far the path leans out of the step and into the next, and how much it swings past them.
      let turn = 0;
      const seg = (a: { x: number; y: number }, b: { x: number; y: number }) => {
        turn++;
        const r1 = drawn(steps.map(s => s.id).join(), turn);
        const r2 = drawn(steps.map(s => s.id).join(), turn + 97);
        const dy = b.y - a.y;
        const swing = (r1 - 0.5) * r.width * 0.5;
        return ` C ${a.x + swing} ${a.y + dy * (0.25 + r1 * 0.5)} ${b.x - swing * (0.4 + r2)} ${b.y - dy * (0.2 + r2 * 0.55)} ${b.x} ${b.y}`;
      };
      let d = `M ${all[0].x} ${all[0].y}`;
      let walked = d;
      let walking = true;
      for (let i = 1; i < all.length; i++) {
        d += seg(all[i - 1], all[i]);
        if (walking && (all[i].done === 'done' || all[i].done === 'now')) walked += seg(all[i - 1], all[i]);
        else walking = false;
      }
      setPath({ d, walked: walked.includes('C') ? walked : '', h: r.height, w: r.width });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => ro.disconnect();
  }, [steps.map(s => s.id + s.when).join(), open, skyOpen]);

  // Scrolling walks through the day: the hour of the point of the path in the middle of the screen sets the sky behind.
  const [hour, setHour] = useState(at);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const mid = window.innerHeight * 0.55;
        const rows = [...el.querySelectorAll<HTMLElement>('.tt-step')];
        const marks = rows.map((row, i) => {
          const rr = row.querySelector('.tt-step-dot')!.getBoundingClientRect();
          return { y: rr.top + rr.height / 2, at: steps[i]?.at ?? at };
        });
        const top = el.getBoundingClientRect();
        const all = [
          { y: top.top, at: Math.min(morning, ...steps.map(s => s.at)) - 30 },
          ...marks,
          { y: top.bottom, at: tail },
        ];
        let m = all[0].at;
        if (mid >= all[all.length - 1].y) m = tail;
        else
          for (let i = 1; i < all.length; i++)
            if (mid < all[i].y) {
              const a = all[i - 1];
              const b = all[i];
              m = a.at + ((b.at - a.at) * (mid - a.y)) / Math.max(1, b.y - a.y);
              break;
            }
        // Before the path is reached, the sky is the sky now.
        if (top.top > mid) m = at;
        setHour(Math.round(m / 5) * 5);
      });
    };
    follow();
    window.addEventListener('scroll', follow, { passive: true });
    window.addEventListener('resize', follow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', follow);
      window.removeEventListener('resize', follow);
    };
  }, [steps.map(s => s.id + s.at).join(), at, open]);

  const forecastAt = (m: number) =>
    now.weather?.hours?.find(h => minutesOf(h.time.slice(11, 16)) === Math.floor(m / 60) * 60);
  const forecast = forecastAt(hour);
  const mood = forecast ? (SKY_OF[forecast.sky] ?? 'cloud') : (sky?.mood ?? 'sun');
  const daypart = daypartAt(hour, rise, set);
  const night = daypart === 'night';
  useEffect(() => {
    if (!sky) return;
    document.body.dataset.daypart = daypart;
    document.body.dataset.skyMood = mood;
  }, [daypart, mood, !!sky]);
  // The sun's (or the moon's) place on its arc across the sky behind, from its rising to its setting.
  const sunT =
    rise != null && set != null && !night
      ? (hour - rise) / Math.max(1, set - rise)
      : night
        ? ((hour - (set ?? 1200) + 1440) % 1440) / Math.max(1, 1440 - ((set ?? 1200) - (rise ?? 420)))
        : 0.5;
  const t = Math.max(0, Math.min(1, sunT));

  return (
    <>
      {sky && (
        <div
          class={`tt-sky-bg sky-${mood} is-${daypart}`}
          aria-hidden="true"
          data-hour={hhmm(hour)}
          style={{ '--orb-x': `${8 + t * 84}%`, '--orb-y': `${150 - Math.sin(t * Math.PI) * 120}px` }}
        >
          {!['cloud', 'fog', 'rain', 'snow', 'storm'].includes(mood) && (
            <span class={night ? 'tt-orb moon' : 'tt-orb sun'} />
          )}
          <Scene mood={mood} night={night} bodies={false} />
          {mood !== 'sun' && (
            <span class="tt-sky-clouds">
              <i />
              <i />
              <i />
            </span>
          )}
        </div>
      )}
      {sky && (
        <div class="tt-sky-row">
          <button
            type="button"
            class="tt-sky-chip"
            data-stop="sky"
            aria-expanded={skyOpen}
            onClick={() => setSkyOpen(!skyOpen)}
          >
            <IconSvg path={sky.night && sky.mood === 'sun' ? ICONS.moon : skyPath(sky.mood)} />
            <b>{sky.temp}°</b> {sky.name}
          </button>
          <span class="tt-sky-clock" aria-live="off">
            {hhmm(hour)}
          </span>
        </div>
      )}
      {skyOpen && skyCard}
      <div class="tt-trail" ref={box}>
        <svg class="tt-trail-path" width={path.w} height={path.h} aria-hidden="true">
          <path class="tt-trail-ahead" d={path.d} />
          {path.walked && <path class="tt-trail-walked" d={path.walked} />}
        </svg>
        {during && whole && visits.length === 0 && (
          <div class="tt-trail-empty">
            <p class="today-none">{W.programNone}</p>
            {focus && (
              <button
                type="button"
                class="pill-btn"
                data-action="program-find"
                onClick={() =>
                  useTravellerToday.getState().openSheet({ stageId: focus.id, mode: 'search', scope: 'all' })
                }
              >
                {W.programFind}
              </button>
            )}
          </div>
        )}
        <ol class="tt-steps" id={during ? 'program' : undefined} aria-label={W.programTitle}>
          {steps.map((s, i) => {
            // A step with its hour takes the weather forecast for it as its decor: its sky's tint, its icon and temperature.
            const f = s.time && minutesOf(s.time) != null ? forecastAt(s.at) : undefined;
            const fMood = f ? (SKY_OF[f.sky] ?? 'cloud') : null;
            const fNight = daypartAt(s.at, rise, set) === 'night';
            return (
              <li
                key={s.id}
                class={`tt-step ${i % 2 ? 'side-r' : 'side-l'} k-${s.kind}${open === s.id ? ' open' : ''}${fMood ? ` fx-${fMood} ${fNight ? 'fx-night' : 'fx-day'}` : ''}`}
                data-stop={s.id}
                data-when={s.when}
                style={{ '--dx': `${Math.round(2 + drawn(s.id) * 24)}%` }}
              >
                {i === 0 && s.kind === 'due' && <span class="tt-step-start">{W.startHere}</span>}
                <button
                  type="button"
                  class="tt-step-head"
                  aria-expanded={open === s.id}
                  onClick={() => setOpen(open === s.id ? null : s.id)}
                >
                  <span class="tt-step-dot" aria-hidden="true">
                    <IconSvg path={s.when === 'done' ? ICONS.check : s.icon} />
                  </span>
                  <span class="tt-step-text">
                    {s.time && (
                      <small>
                        {s.time}
                        {f && fMood && (
                          <span class="tt-step-wx" data-sky={fMood}>
                            <IconSvg path={fMood === 'sun' && fNight ? ICONS.moon : skyPath(fMood)} />
                            {Math.round(f.temperatureC)}°
                          </span>
                        )}
                      </small>
                    )}
                    <b>{s.title}</b>
                    {s.line && <span>{s.line}</span>}
                  </span>
                </button>
                {open === s.id && <div class="tt-step-body">{s.body}</div>}
              </li>
            );
          })}
        </ol>
        <div class="tt-trail-end">{end}</div>
      </div>
    </>
  );
}
