import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useEffect, useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { Scene, skyNow } from '@web/components/molecules/TodayWeather';
import { useWholeTrip } from '@web/components/organisms/TodayProgram';
import { arrivalToTell } from '@web/components/organisms/TodayArrival';
import { TripVisitItem } from '@web/components/organisms/TripVisitItem';
import { KIND_ICONS, kindOf } from '@web/lib/trip';
import type { Stage, TodoItem, Trip, TripNow } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { todoLine } from '@web/components/organisms/TodaySide';
import { SKY_OF, skyPath } from '@web/lib/tripView';
import { useTravellerToday } from '@web/stores/travellerToday';
import { useTrip } from '@web/stores/trip';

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

/** What is important to do today, at the start of the path: a payment, nowhere to sleep, nights without a stage, a visit to book,
 * an arrival to prepare, a request awaiting its host. */
/** The kinds of visit done outdoors, which rain spoils. */
const OUTDOORS = ['nature', 'walk'];

const IMPORTANT: TodoItem['kind'][] = ['pay', 'sleep', 'nights', 'book', 'arrival', 'waiting'];
const TASK_ICONS: Partial<Record<TodoItem['kind'], string>> = {
  pay: 'M3 7h18v10H3zM3 11h18M7 15h3',
  sleep: 'M3 18v-8M3 14h18v4M21 18v-4a3 3 0 0 0-3-3h-7v3M7 12.5a1.5 1.5 0 1 0 0-.01',
  nights: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z',
  book: 'M4 8a2 2 0 0 0 0 4v4h16v-4a2 2 0 0 1 0-4V4H4zM10 4v12',
  arrival: 'M14 10a4 4 0 1 0-3.5 4L4 20.5V22h3v-2h2v-2h2l1.5-1.5',
  waiting: 'M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9',
};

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

type Rgb = [number, number, number];
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * t)) as Rgb;
const rgb = (c: Rgb) => `rgb(${c[0]} ${c[1]} ${c[2]})`;
// The sky's two colours (top, horizon) at the turns of the day, in light and in dark.
const LIGHTS: Record<'night' | 'dawn' | 'day' | 'dusk', { light: [Rgb, Rgb]; dark: [Rgb, Rgb] }> = {
  night: {
    light: [
      [38, 52, 104],
      [108, 122, 170],
    ],
    dark: [
      [6, 12, 32],
      [20, 32, 62],
    ],
  },
  dawn: {
    light: [
      [246, 190, 150],
      [250, 228, 208],
    ],
    dark: [
      [64, 46, 82],
      [40, 42, 72],
    ],
  },
  day: {
    light: [
      [150, 202, 240],
      [226, 238, 246],
    ],
    dark: [
      [22, 58, 92],
      [16, 42, 62],
    ],
  },
  dusk: {
    light: [
      [236, 150, 120],
      [236, 200, 214],
    ],
    dark: [
      [78, 44, 70],
      [40, 34, 64],
    ],
  },
};
const GREY: { light: Rgb; dark: Rgb } = { light: [176, 186, 196], dark: [40, 48, 58] };

/**
 * The sky behind the page at a time of the day, in both schemes: its colours glide from one turn of the day to the next (night,
 * dawn, day, dusk, night) rather than jumping, and a grey sky (cloud, fog, rain, snow, storm) is greyed over them.
 */
function skyColours(at: number, rise: number | null, set: number | null, mood: string): Record<string, string> {
  const r = rise ?? 7 * 60;
  const s = set ?? 20 * 60;
  const marks: [number, keyof typeof LIGHTS][] = [
    [0, 'night'],
    [r - 45, 'night'],
    [r + 15, 'dawn'],
    [r + 120, 'day'],
    [s - 90, 'day'],
    [s, 'dusk'],
    [s + 50, 'night'],
    [24 * 60, 'night'],
  ];
  let i = 1;
  while (i < marks.length - 1 && at > marks[i][0]) i++;
  const [t0, k0] = marks[i - 1];
  const [t1, k1] = marks[i];
  const f = Math.max(0, Math.min(1, (at - t0) / Math.max(1, t1 - t0)));
  const grey = ['cloud', 'fog', 'rain', 'snow', 'storm'].includes(mood) ? 0.55 : mood === 'partly' ? 0.15 : 0;
  const out: Record<string, string> = {};
  for (const scheme of ['light', 'dark'] as const) {
    for (const n of [0, 1]) {
      const c = mixRgb(mixRgb(LIGHTS[k0][scheme][n], LIGHTS[k1][scheme][n], f), GREY[scheme], grey);
      out[`--sky-${scheme}-${n ? 'b' : 'a'}`] = rgb(c);
    }
  }
  return out;
}

type When = 'done' | 'past' | 'now' | 'next' | 'later' | 'day' | 'info';
type Step = {
  id: string;
  at: number;
  when: When;
  icon: string;
  kind: string;
  time: string | null;
  title: string;
  line?: string | null;
  wet?: boolean;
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
  dueCard: ComponentChildren;
  arrivalCard: ComponentChildren;
  outingsCard: ComponentChildren;
  end: ComponentChildren;
}) {
  const W = todayWords();
  const day = now.today;
  const during = day >= trip.from && day <= trip.to;
  const whole = useWholeTrip(trip, during);
  const bookings = useTravellerToday(state => state.bookings);
  const sky = skyNow(now);
  const today = now.weather?.days?.find(d => d.day === day);
  const rise = minutesOf(today?.sunrise);
  const set = minutesOf(today?.sunset);
  const at = minutesOf(now.localTime) ?? 12 * 60;
  const [open, setOpen] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  // Validated or not with a long press, before the trip read again says so.
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  const press = useRef<{ timer?: ReturnType<typeof setTimeout>; fired: boolean }>({ fired: false });
  const [pressing, setPressing] = useState<string | null>(null);
  const forecastAt = (m: number) =>
    now.weather?.hours?.find(h => minutesOf(h.time.slice(11, 16)) === Math.floor(m / 60) * 60);

  // While the page scrolls, the floating magnifier shrinks and fades, so it hides no step's words as they pass under it.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      document.body.dataset.scrolling = '1';
      clearTimeout(timer);
      timer = setTimeout(() => delete document.body.dataset.scrolling, 700);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      clearTimeout(timer);
      delete document.body.dataset.scrolling;
    };
  }, []);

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
    // A step is done when a member validated it (a long press); from a server that does not say, when its hour is past.
    const done = v.id in marks ? marks[v.id] : v.done;
    let when: When = 'later';
    if (done === true) when = 'done';
    else if (start == null) when = 'day';
    else if (start + (v.duration ?? 60) <= at) when = done === false ? 'past' : 'done';
    else if (start <= at) when = 'now';
    else if (!nextSeen) {
      nextSeen = true;
      when = 'next';
    }
    const kind = kindOf(v);
    // Outdoors at an hour of rain (or snow, or storm) still to come: said on the step, the visit can be moved from it.
    const wx = start != null && when !== 'done' && OUTDOORS.includes(kind) ? forecastAt(start) : undefined;
    const wet = !!wx && ((wx.rainChance ?? 0) >= 50 || ['rain', 'storm', 'snow'].includes(SKY_OF[wx.sky] ?? ''));
    steps.push({
      id: `visit:${v.id}`,
      at: start ?? morning,
      when,
      icon: KIND_ICONS[kind],
      kind,
      time: v.time ?? W.allDayShort,
      title: v.title,
      line: wet ? W.rainAhead : (v.place?.name ?? null),
      wet,
      body: (
        <ul class="trip-visits">
          <TripVisitItem visit={v} when={when} />
        </ul>
      ),
    });
  }
  // The stay, only when its arrival has something to tell (a stay cancelled says so at the start of the line, not here).
  if (arrival && arrivalCard && arrivalToTell(arrival, bookings)) {
    // On the day of check-in, at the hour the stay opens its doors, said like a visit's; otherwise at the end of the day.
    const booking = arrival.booking ? bookings.find(b => b.id === arrival.booking!.id) : undefined;
    const opens = arrival.checkIn === day ? (booking?.houseRules?.checkInFrom ?? null) : null;
    const atStay =
      opens && minutesOf(opens) != null
        ? minutesOf(opens)!
        : arrival.checkIn === day
          ? 16 * 60
          : Math.max(...steps.map(s => s.at), 18 * 60);
    steps.push({
      id: 'stay',
      at: atStay + 1,
      when: 'info',
      icon: ICONS.stay,
      kind: 'stay',
      time: opens && minutesOf(opens) != null ? opens.slice(0, 5) : null,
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
  // The steps already done fold into one station, opened with a touch: the step of the hour comes up near the top.
  const doneSteps = steps.filter(s => s.when === 'done');
  const folded = doneSteps.length >= 2;
  const shown: Step[] = [];
  for (const s of steps) {
    if (folded && s === doneSteps[0])
      shown.push({
        id: 'done',
        at: s.at,
        when: 'done',
        icon: ICONS.check,
        kind: 'donegroup',
        time: null,
        title: W.doneSteps(doneSteps.length),
        line: doneSteps.map(d => d.title).join(' · '),
        body: null,
      });
    if (folded && s.when === 'done' && !showDone) continue;
    shown.push(s);
  }
  // The step of the hour, when the hour is known: the one under way, or else the next one.
  const live = (steps.find(s => s.when === 'now') ?? steps.find(s => s.when === 'next'))?.id ?? null;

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
      const W0 = r.width;
      const H0 = r.height;
      if (!pts.length) return setPath({ d: '', walked: '', h: H0, w: W0 });
      // The line runs on to the bottom of the page, past the last station.
      const below = Math.max(0, document.documentElement.scrollHeight - (r.bottom + window.scrollY));
      const last = pts[pts.length - 1];
      const all = [{ x: W0 / 2, y: 0, done: 'done' }, ...pts, { x: last ? last.x : W0 / 2, y: H0 + below, done: null }];
      // A calm line from step to step, curving gently through each.
      const line = all;
      let walkedTo = 0;
      for (
        let i = 1;
        i < all.length && (all[i].done === 'done' || all[i].done === 'past' || all[i].done === 'now');
        i++
      )
        walkedTo = i;
      const d = flowing(line);
      const walked = walkedTo > 0 ? flowing(line.slice(0, walkedTo + 1)) : '';
      setPath({ d, walked, h: H0, w: W0 });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => ro.disconnect();
  }, [steps.map(s => s.id + s.when).join(), open, showDone]);

  // The sky behind is the sky now where the trip is.
  const hour = at;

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

  // A long press on a visit validates it, or takes the validation back: a short buzz says it, the trip is told, and read again.
  const toggle = async (s: Step) => {
    const id = s.id.slice('visit:'.length);
    const next = s.when !== 'done';
    navigator.vibrate?.(next ? 18 : [8, 40, 8]);
    setMarks(m => ({ ...m, [id]: next }));
    const { trip: whole, command, auth, reread } = useTrip.getState();
    if (!whole || !command) return;
    const path = `/trips/${encodeURIComponent(whole.id)}/visits/${encodeURIComponent(id)}/done`;
    if (await command(path, { method: 'PUT', body: { done: next }, auth })) await reread(null);
    else
      setMarks(m => {
        const rest = { ...m };
        delete rest[id];
        return rest;
      });
  };
  const holdStart = (s: Step) => {
    if (!s.id.startsWith('visit:')) return;
    press.current.fired = false;
    clearTimeout(press.current.timer);
    setPressing(s.id);
    press.current.timer = setTimeout(() => {
      press.current.fired = true;
      setPressing(null);
      void toggle(s);
    }, 550);
  };
  const holdEnd = () => {
    clearTimeout(press.current.timer);
    setPressing(null);
  };

  return (
    <>
      {sky && (
        <div
          class={`tt-sky-bg sky-${mood} is-${daypart}`}
          aria-hidden="true"
          data-hour={hhmm(hour)}
          style={{
            '--orb-x': `${10 + t * 80}%`,
            '--orb-y': `${110 - Math.sin(t * Math.PI) * 70}px`,
            ...skyColours(hour, rise, set, mood),
          }}
        >
          {!['cloud', 'fog', 'rain', 'snow', 'storm'].includes(mood) && (
            <span class={night ? 'tt-orb moon' : 'tt-orb sun'} />
          )}
          <Scene mood={mood} night={night} bodies={false} />
        </div>
      )}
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
          {shown.map((s, i) => {
            // A step with its hour takes the weather forecast for it as its decor: its sky's tint, its icon and temperature.
            const f = s.time && minutesOf(s.time) != null ? forecastAt(s.at) : undefined;
            const fMood = f ? (SKY_OF[f.sky] ?? 'cloud') : null;
            const fNight = daypartAt(s.at, rise, set) === 'night';
            return (
              <li
                key={s.id}
                class={`tt-step ${i % 2 ? 'side-r' : 'side-l'} k-${s.kind}${s.id === live ? ' is-live' : ''}${s.wet ? ' is-wet' : ''}${pressing === s.id ? ' pressing' : ''}${open === s.id ? ' open' : ''}${fMood ? ` fx-${fMood} ${fNight ? 'fx-night' : 'fx-day'}` : ''}`}
                data-stop={s.id}
                data-when={s.when}
              >
                {i === 0 && s.kind === 'due' && <span class="tt-step-start">{W.startHere}</span>}
                <button
                  type="button"
                  class="tt-step-head"
                  aria-expanded={s.id === 'done' ? showDone : open === s.id}
                  title={s.id.startsWith('visit:') ? (s.when === 'done' ? W.holdToUndo : W.holdToCheck) : undefined}
                  onPointerDown={() => holdStart(s)}
                  onPointerUp={holdEnd}
                  onPointerLeave={holdEnd}
                  onPointerCancel={holdEnd}
                  onContextMenu={e => s.id.startsWith('visit:') && e.preventDefault()}
                  onClick={() => {
                    if (press.current.fired) {
                      press.current.fired = false;
                      return;
                    }
                    if (s.id === 'done') setShowDone(!showDone);
                    else setOpen(open === s.id ? null : s.id);
                  }}
                >
                  <span class="tt-step-dot" aria-hidden="true">
                    <IconSvg path={s.when === 'done' ? ICONS.check : s.icon} />
                  </span>
                  <span class="tt-step-text">
                    {s.time && (
                      <small>
                        <time class="tt-step-time">{s.time}</time>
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
                {open === s.id && s.body && <div class="tt-step-body">{s.body}</div>}
              </li>
            );
          })}
          <li
            class={`tt-step tt-step-exit ${shown.length % 2 ? 'side-r' : 'side-l'}`}
            data-stop="next-trip"
            data-when="end"
          >
            {end}
          </li>
        </ol>
      </div>
    </>
  );
}
