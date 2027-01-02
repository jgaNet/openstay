import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useEffect, useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { Scene, skyNow } from '@web/components/molecules/TodayWeather';
import { MoveVisit, daysAhead } from '@web/components/molecules/MoveVisit';
import { wanderHere } from '@web/components/molecules/WanderHere';
import { useWholeTrip } from '@web/components/organisms/TodayProgram';
import {
  GUIDE_SPARK,
  VisitGuideAhead,
  VisitGuideDialog,
  VisitGuidePlayer,
  guideActLabel,
} from '@web/components/organisms/VisitGuide';
import { httpLink, longDay, shortDay, type AgendaItem } from '@web/lib/agenda';
import { S, words } from '@web/lib/akoste';
import { pageLink } from '@web/stores/travellerToday';
import {
  KIND_ICONS,
  MODE_ICONS,
  MODE_OF_ROUTE,
  directions,
  kindOf,
  pointOf,
  walkMinutes,
  walkingTo,
  type Place,
} from '@web/lib/trip';
import type { Stage, TodoItem, Trip, TripNow } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { todoLine } from '@web/components/organisms/TodaySide';
import { ROUTE_ICON, SKY_OF, skyPath } from '@web/lib/tripView';
import { useTravellerToday } from '@web/stores/travellerToday';
import { useTrip } from '@web/stores/trip';

/** How long a step is held down to mark its visit done. */
const HOLD_MS = 500;
/** How long a step's round buttons take to fold back. */
const ACTS_OUT_MS = 200;

const ICONS = {
  review: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9Z',
  due: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  stay: 'M3 10.5 12 4l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z',
  outings: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  cancel: 'M18 6 6 18M6 6l12 12',
  settings:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z',
  day: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2ZM4 10h16M8 2v4M16 2v4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z',
  route: 'M3 11 22 2l-9 19-2-8-8-2Z',
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0',
  trip: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2ZM9 4v14M15 6v14',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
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
const IMPORTANT: TodoItem['kind'][] = ['pay', 'sleep', 'nights', 'book', 'arrival', 'waiting'];
/** The icon of a task's action, where it is not the task's own: where to sleep is searched, with a magnifier. */
const ACT_ICONS: Partial<Record<TodoItem['kind'], string>> = {
  sleep: 'M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM20 20l-4.2-4.2',
};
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

const addDay = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
const daysApart = (from: string, to: string) =>
  Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000));

type When = 'done' | 'now' | 'next' | 'later' | 'day' | 'info';
/** One thing a step does, as a round button with its icon: a page or a map to open, or something done at once. */
type Act = {
  icon: string;
  label: string;
  href?: string;
  /** Opened outside Akoste (a map): in a new tab. */
  away?: boolean;
  primary?: boolean;
  /** The attribute that names it, for a test and a reader of the page (`data-route`, `data-action=…`). */
  mark?: Record<string, string>;
  /** Done at once, on the page, instead of a page opened: marking a visit done. */
  onClick?: () => void;
  /** A button that is on or off (a visit done): said to a reader. */
  pressed?: boolean;
};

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
  /** A step of a day after today: the path reaches it with a dotted line. */
  day?: string;
  /** Something lost to put right (a stay cancelled, nothing in its place): a warning, not a mere thing to do. */
  warn?: boolean;
  /** A visit whose time has passed and that nobody marked done: a small sign on its round, until it is. */
  late?: boolean;
  /** What the step does, as round buttons beside its round, on the free side of the line. */
  acts?: Act[];
  /** What is useful to know, shown under it when opened, with its round buttons. */
  note?: string | null;
  /** More to do under it when opened, beside its round buttons: moving a visit to another moment. */
  extra?: ComponentChildren;
  /**
   * A visit at a time: the member's own reminder before it (the storm visit-reminders), its minutes or null, chosen in a small pill
   * under the step's buttons rather than a fourth round one.
   */
  remind?: { minutes: number | null; set: (minutes: number | null) => void };
  /** Touched, it does this instead of opening: a stage ahead opens the search for what to do there. */
  action?: () => void;
  /** A visit of the trip: held down (or « Fait » in it), it is marked done, or not done again. */
  visit?: { id: string; done: boolean };
  /** Opens as a visit does, even with one button: an outing of one's own calendar, with its note and its way there. */
  opens?: boolean;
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
  reviewCard = null,
  end,
  hasNextTrip = false,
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
  /** From the trip's last day on, its review: a station at the end of the line (the storm trip-review). */
  reviewCard?: ComponentChildren;
  end: ComponentChildren;
  /** Whether a trip comes after this one: the path then ends on « Voir le prochain voyage ». */
  hasNextTrip?: boolean;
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
  // The round buttons of a step closing: kept a moment, the time they fold back into its round.
  const [leaving, setLeaving] = useState<string | null>(null);
  const openStep = (s: Step) => {
    const was = steps.find(x => x.id === open);
    if (was?.acts) {
      setLeaving(was.id);
      window.setTimeout(() => setLeaving(id => (id === was.id ? null : id)), ACTS_OUT_MS);
    }
    setOpen(open === s.id ? null : s.id);
  };
  // A visit held down is marked done, or not done again; the touch that ends the hold opens nothing.
  const hold = useRef<{ timer: number; fired: boolean } | null>(null);
  const toggle = (v: { id: string; done: boolean }) => {
    navigator.vibrate?.(15);
    void useTrip.getState().markDone(v.id, !v.done);
  };
  const press = (s: Step) =>
    s.visit
      ? {
          onPointerDown: () => {
            const v = s.visit!;
            const h = { fired: false, timer: 0 };
            h.timer = window.setTimeout(() => {
              h.fired = true;
              toggle(v);
            }, HOLD_MS);
            hold.current = h;
          },
          onPointerUp: () => hold.current && clearTimeout(hold.current.timer),
          onPointerLeave: () => hold.current && clearTimeout(hold.current.timer),
          onPointerCancel: () => hold.current && clearTimeout(hold.current.timer),
          onContextMenu: (e: Event) => e.preventDefault(),
        }
      : {};
  const [skyOpen, setSkyOpen] = useState(false);
  const [shown, setShown] = useState(0);
  // The traveller's own journey there and back (the storm journey-ends): where from, how and when, as they said it.
  const mine = useTravellerToday(state => trip.members.find(m => m.accountId === state.me));
  const home = useTravellerToday(state => state.home);
  const leg = useTravellerToday(state => state.leg);
  // A stage's arrival and departure hours: its Akoste booking's house rules, when the traveller's own booking holds it.
  const myBookings = useTravellerToday(state => state.bookings);
  const rulesOf = (stage: Stage | undefined) =>
    stage?.booking ? (myBookings.find(b => b.id === stage.booking!.id)?.houseRules ?? null) : null;
  // A stage's place to sleep: its listing's name and where it stands on the map, when the traveller's own booking says it.
  const listings = useTravellerToday(state => state.listings);
  const entries = useTravellerToday(state => state.entries);
  const stayOf = (stage: Stage | undefined) => {
    const mine = stage?.booking ? myBookings.find(b => b.id === stage.booking!.id) : undefined;
    const listing = mine ? listings[mine.listingId] : undefined;
    const name = listing?.title ?? stage?.booking?.listingTitle ?? null;
    const at = listing?.location ? `${listing.location.latitude},${listing.location.longitude}` : null;
    return { name, at };
  };
  const [tripShown, setTripShown] = useState(false);
  // The visit whose guide is being asked of an assistant (the storm visit-guide).
  const [guideFor, setGuideFor] = useState<string | null>(null);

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
  // What a task says when opened: for where to sleep, from which day nothing is booked; for a payment, how much and by when.
  const taskNote = (t: TodoItem, detail: string | null): string | null => {
    const here = words().locale;
    const stage = trip.stages.find(x => x.id === t.stageId);
    if (t.kind === 'sleep' && stage) return W.sleepDetail(longDay(t.day ?? stage.checkIn, here));
    if (t.kind === 'pay') {
      const amount = S().money(Number(t.amount), String(t.currency), here);
      return t.action ? W.payAction(t.title) : W.payDetail(amount, t.dueBy ? S().when(t.dueBy, here) : null);
    }
    return detail;
  };
  important.forEach((t, n) => {
    const first = t === due;
    const line = todoLine(t, trip);
    steps.push({
      id: first ? 'due' : `task:${t.kind}:${t.bookingId ?? t.stageId ?? n}`,
      at: Math.min(at, morning) - (important.length - n),
      when: 'info',
      icon: t.lost ? ICONS.due : (TASK_ICONS[t.kind] ?? ICONS.due),
      kind: 'due',
      warn: t.lost === true,
      time: null,
      title: line.text,
      line: first ? W.due : line.detail,
      // Opened: what is useful to know, said as before, and what to do as a round button with its icon (« Chercher », a
      // magnifier).
      body: null,
      note: taskNote(t, line.detail),
      acts: [
        {
          icon: ACT_ICONS[t.kind] ?? TASK_ICONS[t.kind] ?? ICONS.due,
          label: t.kind === 'sleep' ? W.search : W.todoAction[t.kind],
          href: line.href,
          primary: true,
          mark: { 'data-todo': t.kind },
        },
      ],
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
  // On foot from the visit before it that day (the owner, 31 December 2026): about how long, when that is a reasonable walk.
  const walkFromBefore = (day: { place?: Place | null }[], n: number): number | null =>
    n > 0 ? walkMinutes(day[n - 1].place, day[n].place) : null;
  const walkLine = (place: string | null, walk: number | null): string | null =>
    [place, walk !== null ? W.walkFrom(walk) : null].filter(Boolean).join(' · ') || null;
  // A visit's round buttons: its guide asked of the traveller's assistant (made again once it has one), the way to it when it has a
  // place, and the trip where it is. It is validated, or taken back, by holding its round.
  const remind = async (visitId: string, minutes: number | null) => {
    const { command, auth, reread } = useTrip.getState();
    const path = `/trips/${encodeURIComponent(trip.id)}/visits/${encodeURIComponent(visitId)}/reminder`;
    if (await command!(path, { method: 'PUT', body: { minutes }, auth }))
      await reread(minutes ? W.reminderSaved : W.reminderRemoved);
  };
  const visitActs = (
    v: {
      id: string;
      place?: { lat?: number | null; lng?: number | null; name?: string } | null;
      guide?: { steps: number } | null;
    },
    /** Minutes on foot from the visit before it that day, when that is a reasonable walk: the way there is then on foot. */
    walk: number | null = null,
  ): Act[] => {
    const to = pointOf(v.place as Parameters<typeof pointOf>[0]);
    const guided = !!v.guide?.steps;
    return [
      {
        icon: GUIDE_SPARK,
        label: guideActLabel(guided),
        primary: !guided,
        onClick: () => setGuideFor(v.id),
        mark: { 'data-action': 'visit-guide' },
      },
      ...(to
        ? [
            walk !== null
              ? { icon: ICONS.route, label: W.routeWalking, href: walkingTo(to), away: true, mark: { 'data-route': 'walking' } } // prettier-ignore
              : {
                  icon: ICONS.route,
                  label: W.route,
                  href: directions(null, to),
                  away: true,
                  mark: { 'data-route': '' },
                },
          ]
        : []),
      // A gear: the trip, opened where this visit is, to change it there.
      { icon: ICONS.settings, label: W.editInTrip, href: pageLink('trips/', { at: `visit:${v.id}` }, trip.id) },
    ];
  };
  const entryActs = (e: AgendaItem): Act[] => {
    const to = pointOf(e.place as Parameters<typeof pointOf>[0]);
    const page = httpLink(e.url);
    const guided = !!e.guide?.steps;
    return [
      // Its guide, as a visit's (ADR 243): asked of the traveller's assistant, made again once it has one.
      {
        icon: GUIDE_SPARK,
        label: guideActLabel(guided),
        primary: !guided,
        onClick: () => setGuideFor(`entry:${e.id}`),
        mark: { 'data-action': 'entry-guide' },
      },
      ...(to
        ? [{ icon: ICONS.route, label: W.route, href: directions(null, to), away: true, mark: { 'data-route': '' } }]
        : []),
      ...(page
        ? [{ icon: ICONS.link, label: W.entryPage, href: page, away: true, mark: { 'data-entry-page': '' } }]
        : []),
      // A gear: the calendar, where the entry is changed or removed.
      {
        icon: ICONS.settings,
        label: W.editInCalendar,
        href: pageLink('calendar/', { at: e.id }),
        mark: { 'data-entry': e.id },
      },
    ];
  };
  // A visit of an earlier day that nobody marked done comes back the next day, where it can still be: the traveller still
  // at the stage it was planned at, and the visit still open on a day to come. Done after all, it is marked done; not
  // wanted, it is removed; wanted later, it is moved to another moment.
  const stageOn = (d: string) => trip.stages.find(x => x.checkIn <= d && d < x.checkOut) ?? null;
  const here = stageOn(day);
  const missed =
    during && here
      ? (whole?.visits ?? []).filter(
          v =>
            v.day < day &&
            v.day >= trip.from &&
            v.done !== true &&
            stageOn(v.day)?.id === here.id &&
            (!v.window?.length || daysAhead(v.window, { day, time: now.localTime ?? null }).length > 0),
        )
      : [];
  missed
    .sort((x, y) => x.day.localeCompare(y.day) || (x.time ?? '').localeCompare(y.time ?? ''))
    .forEach((v, n) => {
      const kind = kindOf(v);
      const T = words();
      const path = `/trips/${encodeURIComponent(trip.id)}/visits/${encodeURIComponent(v.id)}`;
      steps.push({
        id: `missed:${v.id}`,
        at: Math.min(at, morning) - 0.4 + n * 0.01,
        when: 'next',
        visit: { id: v.id, done: false },
        icon: KIND_ICONS[kind],
        kind,
        late: true,
        time: null,
        title: v.title,
        line: W.missedOn(shortDay(v.day, words().locale)),
        body: null,
        note: W.missedNote,
        acts: [
          {
            icon: ICONS.check,
            label: W.visitDone,
            primary: true,
            onClick: () => toggle({ id: v.id, done: false }),
            mark: { 'data-action': 'visit-done' },
          },
          {
            icon: ICONS.cancel,
            label: W.missedRemove,
            onClick: () => {
              const { command, auth, reread } = useTrip.getState();
              void command!(path, { method: 'DELETE', auth }).then(ok => ok && reread(T.visitRemoved));
            },
            mark: { 'data-action': 'remove-visit' },
          },
        ],
        extra: (
          <MoveVisit
            title={v.title}
            day={day}
            time={v.time}
            window={v.window?.filter(x => x.day >= day)}
            from={day}
            to={trip.to}
            locale={words().locale}
            now={{ day, time: now.localTime ?? null }}
            onMove={async (d, time) => {
              const { command, auth, reread } = useTrip.getState();
              if (await command!(path, { method: 'PATCH', body: { day: d, time }, auth })) await reread(T.visitMoved);
            }}
          />
        ),
      });
    });
  let nextSeen = false;
  for (const [n, v] of visits.entries()) {
    const walk = walkFromBefore(visits, n);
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
    const marked = (v as { done?: boolean }).done === true;
    steps.push({
      id: `visit:${v.id}`,
      at: start ?? morning,
      when: marked ? 'done' : when,
      visit: { id: v.id, done: marked },
      icon: KIND_ICONS[kind],
      kind,
      time: v.time ?? W.allDayShort,
      title: v.title,
      line: walkLine(v.place?.name ?? null, walk),
      body: null,
      acts: visitActs(v, walk),
      remind: v.time ? { minutes: v.reminder ?? null, set: minutes => void remind(v.id, minutes) } : undefined,
      late: !marked && when === 'done',
      note: v.note ?? null,
      // Its guide, read step by step or listened to; none yet, asked of the traveller's assistant (the storm visit-guide).
      extra: v.guide?.steps ? (
        <VisitGuidePlayer tripId={trip.id} visitId={v.id} summary={v.guide} place={v.place} />
      ) : null,
    });
  }
  // What the traveller kept in their own calendar for the day, with or without a trip (« Flâner là où vous êtes »): on the path
  // by its hour, and touched, opened as a visit of the trip is — its note, the way there, its page, and a gear to change it in
  // the calendar, where it lives (the owner, 1 January 2027); its guide played or asked for as a visit's (ADR 243).
  for (const e of entries) {
    const start = minutesOf(e.time);
    const kind = kindOf({ kind: e.kind ?? 'activity' });
    const when: When =
      start == null ? 'day' : start + (e.duration ?? 60) <= at ? 'done' : start <= at ? 'now' : 'later';
    steps.push({
      id: `entry:${e.id}`,
      at: start ?? morning,
      when,
      icon: KIND_ICONS[kind],
      kind,
      time: e.time ?? W.allDayShort,
      title: e.title,
      line: e.place?.name ?? W.inMyCalendar,
      body: null,
      opens: true,
      note: e.note ?? null,
      acts: entryActs(e),
      extra: e.guide?.steps ? (
        <VisitGuidePlayer tripId={null} visitId={e.id} summary={e.guide} place={e.place as Place | null} />
      ) : null,
    });
  }
  if (arrival && arrivalCard && arrival.checkIn > day) {
    // An arrival still to come is something to prepare: yellow, with what is to do before the day, and its day said.
    steps.push({
      id: 'stay',
      at: Math.min(at, morning) - 0.5,
      when: 'info',
      icon: ICONS.stay,
      kind: 'due',
      time: arrival.checkIn === addDay(day) ? W.tomorrow : shortDay(arrival.checkIn, words().locale),
      title: W.prepareArrival(arrival.place.name),
      line: arrival.booking?.listingTitle ?? null,
      body: arrivalCard,
    });
  } else if (arrival && arrivalCard) {
    // On the day of arrival, the hour the place opens its doors, when its house rules say it.
    const opens = arrival.checkIn === day ? (rulesOf(arrival)?.checkInFrom ?? null) : null;
    const atStay = arrival.checkIn === day ? (minutesOf(opens) ?? 16 * 60) : Math.max(...steps.map(s => s.at), 18 * 60);
    steps.push({
      id: 'stay',
      at: atStay + 1,
      when: 'info',
      icon: ICONS.stay,
      kind: 'stay',
      time: opens,
      title: W.arrivalTitle(arrival.place.name),
      line: arrival.booking?.listingTitle ?? null,
      body: arrivalCard,
    });
  }
  // No trip under way: wandering where the traveller is now, their position asked when they touch it.
  if (!during)
    steps.push({
      id: 'wander-here',
      at: Math.min(at, morning) + 1,
      when: 'info',
      icon: ICONS.outings,
      kind: 'outings',
      time: null,
      title: W.wanderHere.title,
      // Touched, it asks the device where the traveller is and opens what to do around it.
      action: wanderHere,
      line: null,
      body: (
        <div class="tt-step-task">
          <p>{W.wanderHere.text}</p>
          <button type="button" class="pill-btn primary" data-action="wander-here" onClick={wanderHere}>
            {W.wanderHere.go}
          </button>
        </div>
      ),
    });
  // On the trip's last day, what to do there comes before the way back, by its hour (the owner, 31 December 2026): nobody wanders
  // in a town they have left.
  const backAt = during && day === trip.to ? minutesOf(mine?.endTime) : null;
  // Before the trip, the traveller is not there yet: nobody wanders in a town they are not in (the owner, 1 January 2027). The step
  // is what to find there for the trip to come, in yellow like what is to prepare; touched, the search of what to do there.
  const openOutings = () =>
    focus && useTravellerToday.getState().openSheet({ stageId: focus.id, mode: 'search', scope: 'all' });
  // It stands with what is to prepare, right after it (where to sleep first, then what to do there), not at the end of the day
  // (the owner, 1 January 2027).
  if (focus && outingsCard && day < trip.from)
    steps.push({
      id: 'outings',
      // Just after the last thing to prepare (each at the morning less its rank, the last a minute before it).
      at: Math.min(at, morning) - 0.75,
      when: 'info',
      icon: ICONS.outings,
      kind: 'due',
      time: null,
      title: W.planOutingsTitle(focus.place.name),
      line: W.planOutingsLine,
      action: openOutings,
      body: null,
    });
  else if (focus && outingsCard)
    steps.push({
      id: 'outings',
      at: Math.min(Math.max(...steps.map(s => s.at), 18 * 60) + 2, backAt == null ? Infinity : backAt - 0.5),
      when: 'info',
      icon: ICONS.outings,
      kind: 'outings',
      time: null,
      title: W.outingsTitle(focus.place.name),
      line: W.outingsLine,
      // Touched, it is « Tout voir » at once: the search of what to do at the stage.
      action: openOutings,
      body: outingsCard,
    });
  // The journey there on the trip's first day and the way back on its last, each with the icon of how the traveller goes.
  const locale = words().locale;
  const order = [...trip.stages].sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  const journey = (d: string): Step[] => {
    const out: Step[] = [];
    // A gear: the trip, opened at the stage the step is about, to change it there.
    const link = (stageId: string): Act[] => [
      { icon: ICONS.settings, label: W.editInTrip, href: pageLink('trips/', { at: `stage:${stageId}` }, trip.id) },
    ];
    // A journey's step opens on its route, from where it leaves to where it goes, by the way the traveller said they travel.
    const TRAVEL: Record<string, string> = { car: 'driving', bike: 'bicycling', walk: 'walking' };
    const route = (
      from: string | null | undefined,
      to: string | null | undefined,
      mode: string | null | undefined,
      stageId: string,
    ): Act[] => [
      ...(to
        ? [
            {
              icon: ICONS.route,
              label: W.route,
              href: `${directions(from, to)}&travelmode=${(mode && TRAVEL[mode]) || (mode ? 'transit' : 'driving')}`,
              away: true,
              primary: true,
              mark: { 'data-route': '' },
            },
          ]
        : []),
      ...link(stageId),
    ];
    const said = (mode: string | null | undefined) => (mode ? (W.modes[mode] ?? null) : null);
    const timing = (time: string | null | undefined, until: number): When => {
      const t = minutesOf(time);
      if (d !== day) return 'later';
      if (t == null) return 'day';
      return t + until <= at ? 'done' : t <= at ? 'now' : 'next';
    };
    const first = order[0];
    const last = order[order.length - 1];
    // The departure from a place on the day it is left, by the hour its house rules give; the arrival at the next on a later day.
    const left = order.find(x => x.checkOut === d);
    const leaves = rulesOf(left)?.checkOutBefore ?? null;
    if (left) {
      out.push({
        id: `stay:leave:${left.id}`,
        at: minutesOf(leaves) ?? 10 * 60,
        when: timing(leaves, 0),
        icon: ICONS.stay,
        kind: 'stay',
        time: leaves,
        // The title says what, in a few words that fit; the place is the line under it.
        title: W.leaveStay,
        line: stayOf(left).name ?? left.place.name,
        body: null,
        acts: link(left.id),
      });
    }
    const arriving = d !== day ? order.find(x => x.checkIn === d) : undefined;
    const opens = rulesOf(arriving)?.checkInFrom ?? null;
    if (arriving && opens) {
      out.push({
        id: `stay:arrive:${arriving.id}`,
        at: minutesOf(opens) ?? 16 * 60,
        when: 'later',
        icon: ICONS.stay,
        kind: 'stay',
        time: opens,
        title: W.arriveStay,
        line: stayOf(arriving).name ?? arriving.place.name,
        // The way to the place itself, where it stands on the map, else to its town.
        body: null,
        acts: route(null, stayOf(arriving).at ?? pointOf(arriving.place), null, arriving.id),
      });
    }
    // A change of city: the way from the stage left to the one reached, with how far and how long when Akoste measured it.
    const reached = order.findIndex((x, i) => i > 0 && x.checkIn === d);
    if (reached > 0) {
      const to = order[reached];
      const fromStage = order[reached - 1];
      const measured = leg && leg.to.id === to.id && leg.from.id === fromStage.id ? leg : null;
      const mode = measured ? (MODE_OF_ROUTE[measured.mode] ?? 'car') : 'car';
      out.push({
        id: `journey:move:${to.id}`,
        at: (minutesOf(leaves) ?? 10 * 60) + 1,
        when: d === day ? 'day' : 'later',
        icon: MODE_ICONS[mode],
        kind: 'journey',
        time: null,
        title: W.journeyMove(fromStage.place.name, to.place.name),
        line: measured ? W.legFacts(measured.km, measured.minutes, measured.mode, measured.estimated) : null,
        body: null,
        acts: route(pointOf(fromStage.place), pointOf(to.place), mode, to.id),
      });
    }
    if (d === trip.from && first) {
      const from = mine?.startPlace?.name ?? home ?? null;
      out.push({
        id: 'journey:there',
        at: minutesOf(mine?.startTime) ?? morning - 0.5,
        when: timing(mine?.startTime, 60),
        icon: (mine?.startMode && MODE_ICONS[mine.startMode]) || ROUTE_ICON,
        kind: 'journey',
        time: mine?.startTime ?? null,
        title: W.journeyThere(first.place.name),
        line: [from ? W.journeyFrom(from) : null, said(mine?.startMode)].filter(Boolean).join(' · ') || null,
        body: null,
        acts: route(pointOf(mine?.startPlace) ?? home, pointOf(first.place), mine?.startMode, first.id),
      });
    }
    if (d === trip.to && last) {
      out.push({
        id: 'journey:back',
        at: minutesOf(mine?.endTime) ?? 23 * 60,
        when: timing(mine?.endTime, 60),
        icon: (mine?.endMode && MODE_ICONS[mine.endMode]) || ROUTE_ICON,
        kind: 'journey',
        time: mine?.endTime ?? null,
        title: W.journeyBack(mine?.endPlace?.name ?? home ?? null),
        line: [W.journeyFrom(last.place.name), said(mine?.endMode)].filter(Boolean).join(' · '),
        body: null,
        acts: route(pointOf(last.place), pointOf(mine?.endPlace) ?? home, mine?.endMode, last.id),
      });
    }
    return out;
  };
  if (during) steps.push(...journey(day));
  if (reviewCard)
    steps.push({
      id: 'review',
      at: Math.max(...steps.map(s => s.at), 21 * 60) + 5,
      when: 'info',
      icon: ICONS.review,
      kind: 'review',
      time: null,
      title: W.reviewTitle,
      line: W.reviewLine,
      body: reviewCard,
    });
  steps.sort((a, b) => a.at - b.at);
  const tail = Math.max(...steps.map(s => s.at), 21 * 60, (set ?? 0) + 60);
  // After today, one day at a time: each touch brings the next day of the trip (« Voir le prochain jour »), or the next stage
  // when one starts that day (« Voir la prochaine étape »), with the visits planned on it; once the trip's last day is on the
  // path, the next trip (« Voir le prochain voyage »). The path reaches them dotted, a day later.
  const groups: { stage: boolean; steps: Step[] }[] = [];
  if (during)
    for (let d = addDay(day); d <= trip.to; d = addDay(d)) {
      const st = trip.stages.find(x => x.checkIn === d);
      const onDay = (whole?.visits ?? [])
        .filter(v => v.day === d)
        .sort((x, y) => (x.time ?? '00:00').localeCompare(y.time ?? '00:00') || x.title.localeCompare(y.title));
      // The stage of the night, else the one last begun (a day past its nights), else the next: a free day always opens what to do.
      const sleptAt =
        order.find(x => x.checkIn <= d && d < x.checkOut) ??
        [...order].reverse().find(x => x.checkIn <= d) ??
        order.find(x => x.checkIn > d) ??
        null;
      const head: Step = {
        id: st ? `stage:${st.id}` : `day:${d}`,
        at: tail,
        when: 'later',
        icon: st ? ICONS.outings : ICONS.day,
        kind: st ? 'stage' : 'day',
        time: shortDay(d, locale),
        title: st ? st.place.name : onDay.length ? W.visitsPlanned(onDay.length) : W.freeDay,
        // A stage ahead, or a day ahead, touched, opens the search for what to do there: at the stage slept at that night.
        action:
          (st ?? sleptAt)
            ? () =>
                useTravellerToday.getState().openSheet({ stageId: (st ?? sleptAt)!.id, mode: 'search', scope: 'all' })
            : undefined,
        line: st
          ? [W.nights(st.nights), onDay.length ? W.visitsPlanned(onDay.length) : null].filter(Boolean).join(' · ')
          : null,
        day: d,
        body: (
          <div class="tt-step-task">
            {st && (
              <p>
                {shortDay(st.checkIn, locale, false)} → {shortDay(st.checkOut, locale, false)}
              </p>
            )}
            <a class="pill-btn" href={pageLink('trips/', {}, trip.id)} data-nav-keep>
              {W.seeStage}
            </a>
          </div>
        ),
      };
      const visitSteps: Step[] = onDay.map((v, n) => {
        const kind = kindOf(v);
        const walk = walkFromBefore(onDay, n);
        return {
          id: `later-visit:${v.id}`,
          at: tail,
          when: 'later',
          visit: { id: v.id, done: v.done === true },
          icon: KIND_ICONS[kind],
          kind,
          time: v.time ?? W.allDayShort,
          title: v.title,
          line: walkLine(v.place?.name ?? null, walk),
          day: d,
          body: null,
          acts: visitActs(v, walk),
          remind: v.time ? { minutes: v.reminder ?? null, set: minutes => void remind(v.id, minutes) } : undefined,
          note: v.note ?? null,
          // Its guide, ready before the day: one line, which opens it (the owner, 31 December 2026).
          extra: v.guide?.steps ? (
            <VisitGuideAhead tripId={trip.id} visitId={v.id} summary={v.guide} place={v.place} />
          ) : null,
        };
      });
      // The way back takes its place among the day's visits by its time, last when it has none.
      const ways = journey(d).map(j => ({ ...j, day: d }));
      // The day opens on leaving the place and the way to the next city, then the stage reached; the rest by its hour.
      const leading = ways.filter(j => j.id.startsWith('stay:leave:') || j.id.startsWith('journey:move:'));
      const back = ways.filter(j => !leading.includes(j));
      const key = (x: Step) => minutesOf(x.time) ?? (x.kind === 'journey' ? 24 * 60 : -1);
      const dayOrder = [...visitSteps, ...back].sort((x, y) => key(x) - key(y));
      // The day's date is said once, on its first step: the way there when the city changes.
      const dated = leading.map((j, n) =>
        n === 0 ? { ...j, time: j.time ? `${shortDay(d, locale)} · ${j.time}` : shortDay(d, locale) } : j,
      );
      groups.push({ stage: !!st, steps: [...dated, leading.length ? { ...head, time: null } : head, ...dayOrder] });
    }
  for (const g of groups.slice(0, shown)) steps.push(...g.steps);
  const nextGroup = groups[shown];
  const more = nextGroup
    ? { label: nextGroup.stage ? W.seeNextStage : W.seeNextDay, go: () => setShown(shown + 1) }
    : hasNextTrip && !tripShown
      ? { label: W.seeNextTrip, go: () => setTripShown(true) }
      : null;
  const exitShown = !nextGroup && (!hasNextTrip || tripShown);

  // The winding path through the buttons, measured once laid out.
  const box = useRef<HTMLDivElement>(null);
  const [path, setPath] = useState<{ d: string; walked: string; later: string; h: number; w: number }>({
    d: '',
    walked: '',
    later: '',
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
          later: !!dot.closest('[data-day]'),
        };
      });
      const W0 = r.width;
      const H0 = r.height;
      if (!pts.length) return setPath({ d: '', walked: '', later: '', h: H0, w: W0 });
      // The line runs on to the bottom of the page, past the last station.
      const below = Math.max(0, document.documentElement.scrollHeight - (r.bottom + window.scrollY));
      const last = pts[pts.length - 1];
      const all = [
        { x: W0 / 2, y: 0, done: 'done', later: false },
        ...pts,
        { x: last ? last.x : W0 / 2, y: H0 + below, done: null, later: !!last?.later },
      ];
      // A calm line from step to step, curving gently through each.
      const line = all;
      let walkedTo = 0;
      for (let i = 1; i < all.length && (all[i].done === 'done' || all[i].done === 'now'); i++) walkedTo = i;
      // Past the last step of today the day changes: from there on the line is dotted.
      const k = line.findIndex(p => p.later);
      const d = flowing(k > 0 ? line.slice(0, k) : line);
      const later = k > 0 ? flowing(line.slice(k - 1)) : '';
      const walked = walkedTo > 0 ? flowing(line.slice(0, walkedTo + 1)) : '';
      setPath({ d, walked, later, h: H0, w: W0 });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => ro.disconnect();
  }, [steps.map(s => s.id + s.when).join(), open, skyOpen, tripShown]);

  // Scrolling walks through the day: the hour of the point of the path in the middle of the screen sets the sky behind.
  const [hour, setHour] = useState(at);
  // The pill says the time it is where the trip is, ticking on from the time Akoste answered; only the sky follows the scroll.
  const [clockNow, setClockNow] = useState(at);
  useEffect(() => {
    const since = Date.now();
    setClockNow(at);
    const tick = window.setInterval(() => setClockNow((at + Math.floor((Date.now() - since) / 60000)) % 1440), 15000);
    return () => window.clearInterval(tick);
  }, [at]);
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

  // The forecast of an hour of today, where the trip is: Akoste answers the hours from now on, so an hour already gone has none.
  const forecastAt = (m: number) =>
    now.weather?.hours?.find(
      h => h.time.slice(0, 10) === now.today && minutesOf(h.time.slice(11, 16)) === Math.floor(m / 60) * 60,
    );
  const todaySky = now.weather?.days?.find(d => d.day === now.today) ?? null;
  // The forecast of a later day where the trip is that day: its stage's own, or today's place's while the trip is still there.
  const forecastOfDay = (d: string) => {
    const stage = trip.stages.find(x => x.checkIn <= d && d < x.checkOut);
    const ahead = now.weather?.stages?.find(x => x.stageId === stage?.id)?.days.find(x => x.day === d);
    if (ahead) return ahead;
    return stage && stage.checkIn <= day ? now.weather?.days?.find(x => x.day === d) : undefined;
  };
  const forecast = forecastAt(hour);
  const mood = forecast ? (SKY_OF[forecast.sky] ?? 'cloud') : (sky?.mood ?? 'sun');
  const daypart = daypartAt(hour, rise, set);
  const night = daypart === 'night';
  const veiled = ['cloud', 'fog', 'rain', 'snow', 'storm'].includes(mood);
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
          {/* Each body stays drawn and fades in or out as the hour scrolled to changes the sky: nothing jumps. */}
          <span class={`tt-orb sun${!veiled && !night ? ' shown' : ''}`} />
          <span class={`tt-orb moon${!veiled && night ? ' shown' : ''}`} />
          <span key={`${mood}-${night}`} class="tt-sky-scene">
            <Scene mood={mood} night={night} bodies={false} />
          </span>
          <span class={`tt-sky-clouds${mood !== 'sun' ? ' shown' : ''}`}>
            <i />
            <i />
            <i />
          </span>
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
            {hhmm(clockNow)}
          </span>
        </div>
      )}
      {skyOpen && skyCard}
      <div class="tt-trail" ref={box}>
        <svg class="tt-trail-path" width={path.w} height={path.h} aria-hidden="true">
          <path class="tt-trail-ahead" d={path.d} />
          {path.later && <path class="tt-trail-later" d={path.later} />}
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
            // The path is longer where more time passes: an hour between two timed steps, a day between two days.
            const prev = steps[i - 1];
            const clock = (x?: Step) => (x?.time ? minutesOf(x.time) : null);
            const dayGap = s.day ? daysApart(prev?.day ?? day, s.day) : 0;
            const minGap = clock(s) != null && clock(prev) != null ? clock(s)! - clock(prev)! : 0;
            const space = dayGap ? Math.min(160, dayGap * 44) : Math.min(120, Math.max(0, minGap) * 0.25);
            // A step with its hour takes the weather forecast for it: its sky's icon and its temperature; an hour already gone, the
            // day's sky alone.
            const timed = !!s.time && minutesOf(s.time) != null;
            const f = timed ? forecastAt(s.at) : undefined;
            // A step of a later day takes that day's forecast, where Akoste answers it.
            const onDay = s.day ? forecastOfDay(s.day) : undefined;
            const fSky = f?.sky ?? onDay?.sky ?? (timed ? todaySky?.sky : undefined);
            const fMood = fSky ? (SKY_OF[fSky] ?? 'cloud') : null;
            const fNight = daypartAt(s.at, rise, set) === 'night';
            return (
              <li
                key={s.id}
                class={`tt-step ${i % 2 ? 'side-r' : 'side-l'} k-${s.kind}${s.warn ? ' warn' : ''}${open === s.id ? ' open' : ''}${fMood ? ` fx-${fMood} ${fNight ? 'fx-night' : 'fx-day'}` : ''}`}
                data-stop={s.id}
                data-when={s.when}
                data-day={s.day}
                style={space ? { marginTop: `${Math.round(space)}px` } : undefined}
              >
                {i === 0 && <span class="tt-step-start">{W.startHere}</span>}
                <button
                  type="button"
                  class="tt-step-head"
                  aria-expanded={open === s.id}
                  data-done={s.visit ? String(s.visit.done) : undefined}
                  data-late={s.late ? '' : undefined}
                  title={s.visit ? (s.late ? `${W.visitLate} · ${W.holdToMark}` : W.holdToMark) : undefined}
                  {...press(s)}
                  onClick={() => {
                    if (hold.current?.fired) return void (hold.current = null);
                    if (s.action) return s.action();
                    // One thing to do and nothing of its own to read: touched, it is done at once, no icon to open first (the
                    // owner, 1 January 2027). A visit keeps its note, its guide and its reminder, so it always opens.
                    const only = !s.visit && !s.opens && s.acts?.length === 1 ? s.acts[0] : null;
                    if (only?.onClick) return only.onClick();
                    if (only?.href) {
                      if (only.away) return void window.open(only.href, '_blank', 'noopener');
                      return void (location.href = only.href);
                    }
                    openStep(s);
                  }}
                >
                  <span class="tt-step-dot" aria-hidden="true">
                    <IconSvg path={(s.visit ? s.visit.done : s.when === 'done') ? ICONS.check : s.icon} />
                  </span>
                  {s.late && <span class="tt-step-late">{W.visitLate}</span>}
                  <span class="tt-step-text">
                    {(s.time || (s.day && fMood)) && (
                      <small>
                        {s.time}
                        {s.remind?.minutes ? (
                          <span class="tt-step-bell" data-reminder={s.remind.minutes}>
                            <IconSvg path={ICONS.bell} />
                          </span>
                        ) : null}
                        {fMood && (
                          <span class="tt-step-wx" data-sky={fMood}>
                            <IconSvg path={fMood === 'sun' && fNight ? ICONS.moon : skyPath(fMood)} />
                            {f ? `${Math.round(f.temperatureC)}°` : onDay ? `${Math.round(onDay.maxC)}°` : null}
                          </span>
                        )}
                      </small>
                    )}
                    <b>{s.title}</b>
                    {s.line && <span>{s.line}</span>}
                  </span>
                </button>
                {s.acts && (open === s.id || leaving === s.id) && (
                  <div class={`tt-acts${open === s.id ? '' : ' leaving'}`} role="group" aria-label={s.title}>
                    {s.acts.map((a, n) =>
                      a.onClick ? (
                        <button
                          type="button"
                          key={a.label}
                          class={`tt-act${a.primary ? ' primary' : ''}`}
                          style={{ '--i': n }}
                          aria-label={a.label}
                          title={a.label}
                          aria-pressed={a.pressed}
                          onClick={a.onClick}
                          {...(a.mark ?? {})}
                        >
                          <IconSvg path={a.icon} />
                        </button>
                      ) : (
                        <a
                          key={a.label}
                          class={`tt-act${a.primary ? ' primary' : ''}`}
                          style={{ '--i': n }}
                          href={a.href}
                          aria-label={a.label}
                          title={a.label}
                          {...(a.away ? { target: '_blank', rel: 'noopener' } : { 'data-nav-keep': '' })}
                          {...(a.mark ?? {})}
                        >
                          <IconSvg path={a.icon} />
                        </a>
                      ),
                    )}
                  </div>
                )}
                {s.acts && (s.note || s.extra || s.remind) && (open === s.id || leaving === s.id) && (
                  <div class={`tt-step-note${open === s.id ? '' : ' leaving'}`}>
                    {s.remind && (
                      // The device's own list over a small pill: a tap opens it, as short as a phone makes it.
                      <label class={`tt-remind${s.remind.minutes ? ' on' : ''}`} data-action="visit-reminder">
                        <IconSvg path={ICONS.bell} />
                        <span>{W.reminder(s.remind.minutes)}</span>
                        <select
                          aria-label={W.reminder(s.remind.minutes)}
                          value={s.remind.minutes ? String(s.remind.minutes) : ''}
                          onChange={e => {
                            const value = (e.currentTarget as HTMLSelectElement).value;
                            s.remind!.set(value ? Number(value) : null);
                          }}
                        >
                          {W.reminderChoices.map(([value, label]) => (
                            <option value={value}>{label}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    {s.note && <StepNote text={s.note} more={W.noteMore} less={W.noteLess} />}
                    {s.extra}
                  </div>
                )}
                {open === s.id && !s.acts && <div class="tt-step-body">{s.body}</div>}
              </li>
            );
          })}
          {more && (
            <li class="tt-step-more">
              <button type="button" class="pill-btn" data-action="more-days" onClick={more.go}>
                {more.label}
              </button>
            </li>
          )}
          {exitShown && (
            <li
              class={`tt-step tt-step-exit ${steps.length % 2 ? 'side-r' : 'side-l'}`}
              data-stop="next-trip"
              data-when="end"
              data-day="after"
              style={{ marginTop: '44px' }}
            >
              {end}
            </li>
          )}
        </ol>
      </div>
      {guideFor?.startsWith('entry:') && entries.some(e => `entry:${e.id}` === guideFor) && (
        <EntryGuideDialog entry={entries.find(e => `entry:${e.id}` === guideFor)!} onClose={() => setGuideFor(null)} />
      )}
      {guideFor && whole?.visits.some(v => v.id === guideFor) && (
        <VisitGuideDialog
          visit={whole.visits.find(v => v.id === guideFor)!}
          trip={{ id: trip.id, name: trip.name }}
          onClose={() => setGuideFor(null)}
        />
      )}
    </>
  );
}

/**
 * A visit's description in its bubble: a lighter text than the page's, its paragraphs kept, three lines at first so that the day stays
 * short on a phone; a longer one opens in place.
 */
function StepNote({ text, more, less }: { text: string; more: string; less: string }) {
  const [whole, setWhole] = useState(false);
  const [long, setLong] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el && !whole) setLong(el.scrollHeight > el.clientHeight + 2);
  }, [text, whole]);
  return (
    <div class="tt-note-text">
      <div ref={box} class={whole ? 'whole' : undefined} data-note-text>
        {text
          .split(/\n+/)
          .filter(line => line.trim())
          .map((line, i) => (
            <p key={i}>{line}</p>
          ))}
      </div>
      {(long || whole) && (
        <button
          type="button"
          class="tt-note-more"
          data-action="note-more"
          aria-expanded={whole}
          onClick={() => setWhole(w => !w)}
        >
          {whole ? less : more}
        </button>
      )}
    </div>
  );
}

/** The guide of an entry of the traveller's own calendar asked of their assistant (ADR 243): no trip, no guide of others offered. */
export function EntryGuideDialog({ entry: e, onClose }: { entry: AgendaItem; onClose: () => void }) {
  return (
    <VisitGuideDialog
      visit={{
        id: e.id,
        title: e.title,
        day: e.day,
        time: e.time ?? null,
        place: (e.place ?? null) as Place | null,
        guide: e.guide ?? null,
        sourceId: null,
      }}
      trip={null}
      onClose={onClose}
    />
  );
}
