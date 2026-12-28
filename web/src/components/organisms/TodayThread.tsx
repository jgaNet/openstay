import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useEffect, useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { Scene, skyNow } from '@web/components/molecules/TodayWeather';
import { useWholeTrip } from '@web/components/organisms/TodayProgram';
import { TripVisitItem } from '@web/components/organisms/TripVisitItem';
import { KIND_ICONS, kindOf } from '@web/lib/trip';
import type { Stage, TodoItem, Trip, TripNow } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { todoLine } from '@web/components/organisms/TodaySide';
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

/** What is important to do today, at the start of the path: a payment, nowhere to sleep, nights without a stage, a visit to book,
 * an arrival to prepare, a request awaiting its host. */
const IMPORTANT: TodoItem['kind'][] = ['pay', 'sleep', 'nights', 'book', 'arrival', 'waiting'];
const TASK_ICONS: Partial<Record<TodoItem['kind'], string>> = {
  pay: 'M3 7h18v10H3zM3 11h18M7 15h3',
  sleep: 'M3 18v-8M3 14h18v4M21 18v-4a3 3 0 0 0-3-3h-7v3M7 12.5a1.5 1.5 0 1 0 0-.01',
  nights: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z',
  book: 'M4 8a2 2 0 0 0 0 4v4h16v-4a2 2 0 0 1 0-4V4H4zM10 4v12',
  arrival: 'M14 10a4 4 0 1 0-3.5 4L4 20.5V22h3v-2h2v-2h2l1.5-1.5',
  waiting: 'M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9',
};

/** A smooth line through points (Catmull-Rom, as cubic curves). */
function smooth(p: { x: number; y: number }[]): string {
  let d = `M ${p[0].x.toFixed(1)} ${p[0].y.toFixed(1)}`;
  for (let i = 0; i < p.length - 1; i++) {
    const p0 = p[i - 1] ?? p[i];
    const p1 = p[i];
    const p2 = p[i + 1];
    const p3 = p[i + 2] ?? p2;
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C ${c1.x.toFixed(1)} ${c1.y.toFixed(1)} ${c2.x.toFixed(1)} ${c2.y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

/**
 * The path through points in right angles with rounded corners, as a line on a transit map: down from a point, a soft turn, across
 * between the two rows, a soft turn, and down into the next point.
 */
function flowing(p: { x: number; y: number }[]): string {
  const f = (n: number) => n.toFixed(1);
  let d = `M ${f(p[0].x)} ${f(p[0].y)}`;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1];
    const b = p[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (Math.abs(dx) < 2 || dy <= 0) {
      d += ` L ${f(b.x)} ${f(b.y)}`;
      continue;
    }
    const sx = Math.sign(dx);
    const ym = a.y + dy / 2;
    const r = Math.min(16, Math.abs(dx) / 2, dy / 4);
    d += ` L ${f(a.x)} ${f(ym - r)} Q ${f(a.x)} ${f(ym)} ${f(a.x + sx * r)} ${f(ym)}`;
    d += ` L ${f(b.x - sx * r)} ${f(ym)} Q ${f(b.x)} ${f(ym)} ${f(b.x)} ${f(ym + r)} L ${f(b.x)} ${f(b.y)}`;
  }
  return d;
}

type FakeMap = { roads: string[]; river: string; contours: string[] };

/**
 * A drawn map under the path, as in a travel notebook: a river winding down, two roads in a fine line and a few contour lines,
 * drawn from the steps so it keeps its shape; a backdrop for the stroll, not a place.
 */
function fakeMap(w: number, h: number, rnd: (k: number) => number): FakeMap {
  const across = (k: number) => {
    const y0 = h * (0.2 + rnd(k) * 0.6);
    const y1 = y0 + (rnd(k + 1) - 0.5) * h * 0.3;
    return `M -10 ${y0.toFixed(0)} C ${(w * 0.35).toFixed(0)} ${(y0 + (rnd(k + 2) - 0.5) * 120).toFixed(0)} ${(w * 0.65).toFixed(0)} ${(y1 + (rnd(k + 3) - 0.5) * 120).toFixed(0)} ${w + 10} ${y1.toFixed(0)}`;
  };
  const roads = [across(10), across(20)];
  const rx = (k: number) => (w * (0.15 + rnd(800 + k) * 0.7)).toFixed(0);
  const river = `M ${rx(0)} -20 C ${rx(1)} ${(h * 0.3).toFixed(0)} ${rx(2)} ${(h * 0.5).toFixed(0)} ${rx(3)} ${(h * 0.65).toFixed(0)} S ${rx(4)} ${(h * 0.95).toFixed(0)} ${rx(5)} ${h + 20}`;
  // Contour lines: a hill drawn as three rings, off to one side.
  const cx = rnd(900) < 0.5 ? w * 0.12 : w * 0.88;
  const cy = h * (0.25 + rnd(901) * 0.5);
  const contours = [1, 2, 3].map(n => {
    const p = Array.from({ length: 8 }, (_, j) => {
      const a = (j / 8) * Math.PI * 2;
      const rr = n * 26 * (0.85 + rnd(910 + n * 10 + j) * 0.3);
      return { x: cx + Math.cos(a) * rr * 1.3, y: cy + Math.sin(a) * rr };
    });
    return smooth([...p, p[0], p[1], p[2]]);
  });
  return { roads, river, contours };
}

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
  tasks,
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
  tasks: TodoItem[];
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
  // The start of the path: every important thing to do today, the most urgent first — the first one with its card, the others
  // with what they are about and the page that does it.
  const important = tasks.filter(t => IMPORTANT.includes(t.kind));
  important.forEach((t, n) => {
    const first = t === due;
    const line = todoLine(t, trip);
    steps.push({
      id: first ? 'due' : `task:${t.kind}:${t.bookingId ?? t.stageId ?? n}`,
      at: Math.min(at, morning) - (important.length - n),
      when: 'info',
      icon: TASK_ICONS[t.kind] ?? ICONS.due,
      kind: 'due',
      time: null,
      title: line.text,
      line: first ? W.due : line.detail,
      body: first ? (
        dueCard
      ) : (
        <div class="tt-step-task" data-todo={t.kind}>
          {line.detail && <p>{line.detail}</p>}
          <a class={`pill-btn${t.kind === 'pay' ? ' primary' : ''}`} href={line.href} data-nav-keep>
            {W.todoAction[t.kind]}
          </a>
        </div>
      ),
    });
  });
  if (due && !important.includes(due))
    steps.push({
      id: 'due',
      at: Math.min(at, morning) - important.length - 1,
      when: 'info',
      icon: ICONS.due,
      kind: 'due',
      time: null,
      title: todoLine(due, trip).text,
      line: W.due,
      body: dueCard,
    });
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
  steps.sort((a, b) => a.at - b.at);
  const tail = Math.max(...steps.map(s => s.at), 21 * 60, (set ?? 0) + 60);

  // The winding path through the buttons, measured once laid out.
  const box = useRef<HTMLDivElement>(null);
  const [path, setPath] = useState<{ d: string; walked: string; h: number; w: number; map?: FakeMap }>({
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
      const W0 = r.width;
      const H0 = r.height;
      const seed = steps.map(s => s.id).join();
      const rnd = (k: number) => drawn(seed, k);
      const map = fakeMap(W0, H0, rnd);
      if (!pts.length) return setPath({ d: '', walked: '', h: H0, w: W0, map });
      const all = [{ x: W0 / 2, y: 0, done: 'done' }, ...pts, { x: W0 / 2, y: H0, done: null }];
      // A calm line from step to step, curving gently through each.
      const line = all;
      let walkedTo = 0;
      for (let i = 1; i < all.length && (all[i].done === 'done' || all[i].done === 'now'); i++) walkedTo = i;
      const d = flowing(line);
      const walked = walkedTo > 0 ? flowing(line.slice(0, walkedTo + 1)) : '';
      setPath({ d, walked, h: H0, w: W0, map });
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
          return { y: rr.top + rr.height / 2, at: steps[i]?.at ?? tail };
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
        // At the top of the page the sky is the sky now; scrolling down blends it into the hour of the path in view.
        const blend = Math.min(1, window.scrollY / 220);
        if (top.top > mid) m = at;
        m = at + (m - at) * blend;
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
        {path.map && (
          <svg class="tt-trail-map" width={path.w} height={path.h} aria-hidden="true">
            {path.map.contours.map((d, i) => (
              <path key={`c${i}`} class="map-contour" d={d} />
            ))}
            <path class="map-river" d={path.map.river} />
            <path class="map-river-edge" d={path.map.river} />
            {path.map.roads.map((d, i) => (
              <path key={`r${i}`} class="map-road" d={d} />
            ))}
          </svg>
        )}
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
          <li
            class={`tt-step tt-step-exit ${steps.length % 2 ? 'side-r' : 'side-l'}`}
            data-stop="next-trip"
            data-when="end"
            style={{ '--dx': '14%' }}
          >
            {end}
          </li>
        </ol>
      </div>
    </>
  );
}
