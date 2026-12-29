/**
 * The traveller's dashboard (today/), what it derives from what the API answers, with nothing of the page's around it: which trip
 * it is about, how far the trip is, where each stage sleeps, what is due and in which order, what the stays cost, what a thing to do
 * found around a stage would be kept as. Every day here is Akoste's (GET /trips/{id}/now answers it), never the device's: the
 * helpers read no clock. Plain TypeScript with no import, so that `node --test` reads it as it is (tests/site/traveller-today.test.mjs).
 */

export type Place = { name: string; lat?: number | null; lng?: number | null };
export type TripSummary = { id: string; name: string; from: string; to: string; stages?: number; members?: number };
export type StageBooking = {
  id: string;
  status?: string;
  cancelled: boolean;
  listingId?: string | null;
  listingTitle?: string | null;
};
export type Elsewhere = { name: string | null; address: string | null; reference: string | null };
export type Stage = {
  id: string;
  place: Place;
  checkIn: string;
  checkOut: string;
  nights: number;
  booking: StageBooking | null;
  bookedElsewhere?: Elsewhere | null;
  /** What is worth knowing there, written by a member or their assistant. */
  guide?: string | null;
};
export type Visit = {
  id: string;
  title: string;
  kind?: string;
  day: string;
  time: string | null;
  place?: Place | null;
};
export type Member = {
  accountId: string;
  name: string | null;
  owner: boolean;
  /** Where they set out from to reach the first stage, and where they go after the last (the storm journey-ends). */
  startPlace?: Place | null;
  startMode?: string | null;
  startTime?: string | null;
  endPlace?: Place | null;
  endMode?: string | null;
  endTime?: string | null;
};
export type Trip = {
  id: string;
  name: string;
  from: string;
  to: string;
  ownerId?: string;
  invitation?: string;
  members: Member[];
  stages: Stage[];
  visits: Visit[];
};
export type Problem = {
  kind: string;
  day: string;
  days?: string[];
  stageId?: string;
  place?: string;
  bookingId?: string;
  visitId?: string;
  title?: string;
  time?: string | null;
};
/** Where a trip stands on Akoste's day and hour (GET /trips/{id}/now). */
export type TripNow = {
  today: string;
  localTime?: string | null;
  timeZone?: string | null;
  phase: 'before' | 'during' | 'after';
  stage: { id: string } | null;
  nextStage: { id: string } | null;
  leaving: { id: string } | null;
  /** The weather where the trip is that day (GET /trips/{id}/now), when it is known. */
  weather?: {
    place: string;
    days: {
      day: string;
      sky: string;
      minC: number;
      maxC: number;
      rainChance: number | null;
      sunrise?: string | null;
      sunset?: string | null;
    }[];
    hours: { time: string; sky: string; temperatureC: number; rainChance: number | null }[];
    /** The forecast where each next stage is, on its own days. */
    stages?: { stageId: string; place: string; days: { day: string; sky: string; minC: number; maxC: number }[] }[];
  } | null;
  problems: Problem[];
};
export type HouseRules = {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
};
/** A booking of the traveller's (GET /bookings/mine), with where its stay stands on Akoste's day (`stay`). */
export type MyBooking = {
  id: string;
  listingId: string;
  status: string;
  checkIn: string;
  checkOut: string;
  guests?: number;
  total: number;
  currency: string;
  stay?: 'upcoming' | 'ongoing' | 'past' | string;
  paidAt?: string | null;
  expiresAt?: string;
  houseRules?: HouseRules;
  payment?: { status: string; amount?: number; dueBy?: string; actionUrl?: string } | null;
};
export type Conversation = { id: string; listingId: string; unread: number; lastMessageAt?: string };

/** The statuses of a booking that no longer holds its nights. */
export const LOST = ['cancelled', 'declined', 'expired', 'lapsed', 'withdrawn'];

/** The whole days from `from` to `to` (YYYY-MM-DD), negative when `to` is before. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** `day` moved by `n` days. */
export const addDays = (day: string, n: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The trip the dashboard is about on `today`: the one under way, else the next to start; none when every trip is over. */
export function pickTrip<T extends { from: string; to: string }>(trips: T[], today: string): T | null {
  const current = trips.filter(t => t.from <= today && today <= t.to).sort((a, b) => a.from.localeCompare(b.from));
  if (current.length) return current[0];
  return trips.filter(t => t.from > today).sort((a, b) => a.from.localeCompare(b.from))[0] ?? null;
}

/** The trips worth switching to: under way or to come, the soonest first. */
export const comingTrips = <T extends { from: string; to: string }>(trips: T[], today: string): T[] =>
  trips.filter(t => t.to >= today).sort((a, b) => a.from.localeCompare(b.from));

export type Countdown =
  | { kind: 'today' }
  | { kind: 'tomorrow' }
  | { kind: 'in'; days: number }
  | { kind: 'day'; day: number; of: number }
  | { kind: 'over' };

/** How far the trip is on `today`: its start to come, or its day among its days (the first and the last both counted). */
export function countdown(trip: { from: string; to: string }, today: string): Countdown {
  if (today > trip.to) return { kind: 'over' };
  const until = daysBetween(today, trip.from);
  if (until > 1) return { kind: 'in', days: until };
  if (until === 1) return { kind: 'tomorrow' };
  if (until === 0) return { kind: 'today' };
  return { kind: 'day', day: daysBetween(trip.from, today) + 1, of: daysBetween(trip.from, trip.to) + 1 };
}

/** A booking that owes nothing more: paid on Akoste, declared paid to the host, or free. */
export const settled = (b: MyBooking): boolean =>
  !!b.paidAt || b.payment?.status === 'paid' || b.payment?.status === 'declared' || !(Number(b.total) > 0);

export type StageState =
  | { kind: 'paid'; bookingId: string }
  | { kind: 'toPay'; bookingId: string; dueBy: string | null; amount: number; currency: string; action: boolean }
  | { kind: 'paying'; bookingId: string }
  | { kind: 'requested'; bookingId: string; expiresAt: string | null }
  | { kind: 'booked'; bookingId: string; mine: boolean }
  | { kind: 'elsewhere'; elsewhere: Elsewhere }
  | { kind: 'cancelled' }
  | { kind: 'none' };

/**
 * Where a stage sleeps: an Akoste booking (the traveller's own, read with its payment, or a companion's, read from the trip), the
 * nights said booked elsewhere, a booking that no longer holds, or nowhere yet.
 */
export function stageState(stage: Stage, bookings: MyBooking[]): StageState {
  const held = stage.booking;
  const mine = held ? bookings.find(b => b.id === held.id) : undefined;
  const status = mine?.status ?? held?.status ?? null;
  if (held && !held.cancelled && !(status && LOST.includes(status))) {
    if (status === 'requested') return { kind: 'requested', bookingId: held.id, expiresAt: mine?.expiresAt ?? null };
    if (!mine) return { kind: 'booked', bookingId: held.id, mine: false };
    if (settled(mine)) return mine.paidAt || mine.payment ? { kind: 'paid', bookingId: mine.id } : { kind: 'booked', bookingId: mine.id, mine: true }; // prettier-ignore
    if (mine.payment?.status === 'pending') return { kind: 'paying', bookingId: mine.id };
    return {
      kind: 'toPay',
      bookingId: mine.id,
      dueBy: mine.payment?.dueBy ?? null,
      amount: Number(mine.payment?.amount ?? mine.total),
      currency: mine.currency,
      action: mine.payment?.status === 'requires_action',
    };
  }
  if (stage.bookedElsewhere) return { kind: 'elsewhere', elsewhere: stage.bookedElsewhere };
  if (held) return { kind: 'cancelled' };
  return { kind: 'none' };
}

/** The stage a day is spent at: the one slept at that night, else the one left that day. */
export const stageOn = (trip: Trip, day: string): Stage | null =>
  trip.stages.find(s => s.checkIn <= day && day < s.checkOut) ?? trip.stages.find(s => s.checkOut === day) ?? null;

/** The stages in the order of the trip. */
export const inOrder = (trip: Trip): Stage[] => [...trip.stages].sort((a, b) => a.checkIn.localeCompare(b.checkIn));

/** The stage the dashboard is about: where the traveller is (or leaves today), else the next one, else the first not over. */
export function focusStage(trip: Trip, now: TripNow): Stage | null {
  const byId = (id: string | undefined) => trip.stages.find(s => s.id === id) ?? null;
  return (
    byId(now.stage?.id) ??
    byId(now.nextStage?.id) ??
    byId(now.leaving?.id) ??
    inOrder(trip).find(s => s.checkOut > now.today) ??
    null
  );
}

/** The stay whose arrival is told: the next stage's from the day before it starts, else the one under way, else the next. */
export function arrivalStage(trip: Trip, now: TripNow): Stage | null {
  const next = trip.stages.find(s => s.id === now.nextStage?.id) ?? null;
  const here = trip.stages.find(s => s.id === now.stage?.id) ?? null;
  if (next && (!here || daysBetween(now.today, next.checkIn) <= 1)) return next;
  return here ?? focusStage(trip, now);
}

/** The next journey of the trip, from a stage to the following one: the one ahead of where the traveller is, or the first. */
export function nextLeg(trip: Trip, now: TripNow): { from: Stage; to: Stage } | null {
  const stages = inOrder(trip);
  const at = trip.stages.find(s => s.id === (now.stage ?? now.leaving)?.id);
  const from = at ?? (now.phase === 'before' ? stages[0] : null);
  if (!from) return null;
  const to = stages.find(s => s.checkIn >= from.checkOut && s.id !== from.id);
  return to ? { from, to } : null;
}

export type TodoKind = 'pay' | 'arrival' | 'stay' | 'sleep' | 'nights' | 'book' | 'messages' | 'review' | 'waiting';
export type TodoItem = {
  kind: TodoKind;
  /** What it is about: a booking's place, a stage's, a visit's title. */
  title: string;
  dueBy?: string | null;
  bookingId?: string;
  stageId?: string;
  conversationId?: string;
  amount?: number;
  currency?: string;
  /** A payment the bank asks the traveller to act on. */
  action?: boolean;
  /** How many: unread messages, nights without a stage. */
  count?: number;
  /** Where to sleep is to find again: the stay booked there was cancelled or lapsed, and nothing took its place. */
  lost?: boolean;
  day?: string;
};

/** The order of what is due (as show_my_todo orders it): what lapses first, then what waits on the traveller, then what keeps. */
export const URGENCY: TodoKind[] = [
  'pay',
  'arrival',
  'stay',
  'sleep',
  'nights',
  'book',
  'messages',
  'review',
  'waiting',
];

/**
 * What is the traveller's to do, the most urgent first: the rule of show_my_todo for their bookings (a payment before it lapses, an
 * arrival within a week, a stay under way, a request waiting for its host, a review while its window is open), what the trip says
 * is left to settle (a stage with nowhere to sleep, nights without a stage, a visit to book) and the unread conversations.
 */
export function todoOf({
  bookings,
  today,
  titleOf,
  problems = [],
  trip = null,
  conversations = [],
}: {
  bookings: MyBooking[];
  today: string;
  titleOf: (listingId: string) => string;
  problems?: Problem[];
  trip?: Trip | null;
  conversations?: Conversation[];
}): TodoItem[] {
  const items: TodoItem[] = [];
  for (const b of bookings) {
    const at = { bookingId: b.id, title: titleOf(b.listingId) };
    if (b.status === 'requested') {
      items.push({ kind: 'waiting', ...at, dueBy: b.expiresAt ?? null });
      continue;
    }
    if (b.status !== 'confirmed') continue;
    if (!settled(b) && b.stay !== 'past' && b.payment?.status !== 'pending') {
      items.push({
        kind: 'pay',
        ...at,
        dueBy: b.payment?.dueBy ?? null,
        amount: Number(b.payment?.amount ?? b.total),
        currency: b.currency,
        action: b.payment?.status === 'requires_action',
      });
      continue;
    }
    if (b.stay === 'ongoing') items.push({ kind: 'stay', ...at, day: b.checkOut });
    else if (b.stay === 'upcoming' && daysBetween(today, b.checkIn) <= 7)
      items.push({ kind: 'arrival', ...at, dueBy: b.checkIn, day: b.checkIn });
    else if (b.stay === 'past' && b.checkOut <= today && daysBetween(b.checkOut, today) <= 14)
      items.push({ kind: 'review', ...at, dueBy: addDays(b.checkOut, 14) });
  }
  for (const p of problems) {
    if (p.kind === 'stageNotBooked' || p.kind === 'bookingCancelled')
      items.push({
        kind: 'sleep',
        title: p.place ?? '',
        stageId: p.stageId,
        dueBy: p.day,
        day: p.day,
        ...(p.kind === 'bookingCancelled' ? { lost: true } : {}),
      });
    else if (p.kind === 'nightsWithoutStage')
      items.push({ kind: 'nights', title: trip?.name ?? '', count: (p.days ?? [p.day]).length, dueBy: p.day, day: p.day }); // prettier-ignore
    else if (p.kind === 'visitToBook') items.push({ kind: 'book', title: p.title ?? '', dueBy: p.day, day: p.day });
  }
  for (const c of conversations)
    if (c.unread > 0)
      items.push({ kind: 'messages', title: titleOf(c.listingId), conversationId: c.id, count: c.unread });
  return items.sort(
    (a, b) => URGENCY.indexOf(a.kind) - URGENCY.indexOf(b.kind) || (a.dueBy ?? '9999').localeCompare(b.dueBy ?? '9999'),
  );
}

/** The first thing due, the one shown first: a payment of this trip's stays before any other, then any other payment. */
export function dueFirst(items: TodoItem[], trip: Trip | null): TodoItem | null {
  const ofTrip = new Set((trip?.stages ?? []).map(s => s.booking?.id).filter(Boolean));
  const pays = items.filter(i => i.kind === 'pay');
  return pays.find(i => ofTrip.has(i.bookingId)) ?? pays[0] ?? items.find(i => i.kind === 'sleep') ?? null;
}

export type Budget = {
  currency: string;
  total: number;
  paid: number;
  remaining: number;
};

/**
 * What the trip's stays cost, by currency: the traveller's own Akoste bookings held by its stages, their total, what of it is paid
 * and what is left to pay; `uncounted`, the stages that sleep elsewhere or in a companion's booking, whose price Akoste does not know.
 */
export function budgetOf(trip: Trip, bookings: MyBooking[]): { lines: Budget[]; uncounted: number } {
  const lines = new Map<string, Budget>();
  let uncounted = 0;
  for (const stage of trip.stages) {
    const state = stageState(stage, bookings);
    const mine = stage.booking ? bookings.find(b => b.id === stage.booking!.id) : undefined;
    if (!mine || state.kind === 'cancelled' || state.kind === 'none' || state.kind === 'elsewhere') {
      if (state.kind === 'elsewhere' || state.kind === 'booked') uncounted++;
      continue;
    }
    const line = lines.get(mine.currency) ?? { currency: mine.currency, total: 0, paid: 0, remaining: 0 };
    const total = Number(mine.total) || 0;
    line.total += total;
    if (settled(mine)) line.paid += total;
    else line.remaining += total;
    lines.set(mine.currency, line);
  }
  return { lines: [...lines.values()], uncounted };
}

/** Text compared as a person reads it: without case, accents or spaces at its ends. */
export const fold = (text: string): string =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** Whether every word of `query` is in one of `texts`. */
export function matches(query: string, ...texts: (string | null | undefined)[]): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold(texts.filter(Boolean).join(' '));
  return words.every(w => hay.includes(w));
}

/** A link pasted in the field (`https://…`, `www.…`), as the link it is; null for words. */
export function linkIn(text: string): string | null {
  const t = String(text ?? '').trim();
  if (/^https?:\/\/[^\s]+$/i.test(t)) return t;
  if (/^www\.[^\s]+\.[^\s]+$/i.test(t)) return `https://${t}`;
  return null;
}

/** A name for a link found elsewhere, until the traveller gives one: its site, without `www.`. */
export function nameOfLink(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** The visit of the trip a thing found already is, by its title: kept on its day. */
export const keptAs = (trip: Trip, title: string): Visit | null =>
  trip.visits.find(v => fold(v.title) === fold(String(title).slice(0, 120))) ?? null;

/** The days of a stage a visit can be on: from its arrival to its departure, both counted. */
export function stageDays(stage: { checkIn: string; checkOut: string }): string[] {
  const days: string[] = [];
  for (let d = stage.checkIn; d <= stage.checkOut && days.length < 62; d = addDays(d, 1)) days.push(d);
  return days;
}

/** The day a thing to do is added on: its own day when it is within the trip, else the stage's first day from today on. */
export function dayFor(
  thing: { day?: string | null },
  stage: { checkIn: string; checkOut: string },
  today: string,
): string {
  if (thing.day && thing.day >= stage.checkIn && thing.day <= stage.checkOut) return thing.day;
  return stage.checkIn >= today ? stage.checkIn : today <= stage.checkOut ? today : stage.checkIn;
}

/** The initials a member's face shows. */
export const initial = (name: string | null | undefined): string => (name || '?').trim().charAt(0).toUpperCase() || '?';
