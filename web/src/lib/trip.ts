/**
 * A trip as the API answers it (GET /trips/{id}, ADR 179), and what the trip page derives from it: its days, the stages on a
 * day, the routes on a map (Google Maps' directions) and each day's plan, as plan_trip answers it to the assistant's view.
 */
import { addDays, KINDS } from '@web/lib/agenda';
import type { ItineraryPoint } from '@web/lib/akosteMap';

export type Place = { name: string; lat?: number | null; lng?: number | null };
export type Booking = { id: string; cancelled: boolean; listingTitle?: string | null; status?: string };
export type BookedElsewhere = { name: string | null; address: string | null; reference: string | null };
export type Stage = {
  id: string;
  place: Place;
  checkIn: string;
  checkOut: string;
  nights: number;
  booking: Booking | null;
  bookedElsewhere?: BookedElsewhere | null;
  /** What is worth knowing there, written by a member or their assistant. */
  guide?: string | null;
};
export type Visit = {
  id: string;
  title: string;
  kind?: string;
  day: string;
  time: string | null;
  duration: number | null;
  place: Place | null;
  note: string | null;
  url: string | null;
  reservation?: string;
  reservationRef?: string | null;
  /** The days and hours it can be moved within, as its source gave them; none: any day of the trip. */
  window?: { day: string; opens: string | null; closes: string | null }[] | null;
  /** Marked done by a member of the trip (PUT /trips/{id}/visits/{visitId}/done). */
  done?: boolean;
  /** What its guide is, when it has one (ADR 238): read it all with GET /trips/{id}/visits/{visitId}/guide. */
  guide?: VisitGuideSummary | null;
  /** The card it was kept from (ADR 242): the guides others shared of that card are offered to it. */
  sourceId?: string | null;
  /** The reader's own reminder before it, in minutes (the storm visit-reminders): an alarm in their calendar of the trip. */
  reminder?: number | null;
};
export type VisitGuideSummary = {
  guideId: string;
  language: string;
  title: string;
  steps: number;
  minutes: number;
  version: number;
  /** How many of its steps the reader finished (ADR 239). */
  completedSteps?: number;
};
/** Where the reader is in a guide, theirs alone (ADR 239). */
export type GuideProgress = {
  currentStepId: string | null;
  completedStepIds: string[];
  completedSteps: number;
};
/** A visit's guide, all of it (GET /trips/{id}/visits/{visitId}/guide). */
export type VisitGuide = {
  id: string;
  version: number;
  progress?: GuideProgress;
  title: string;
  introduction: string | null;
  minutes: number;
  steps: {
    id: string;
    title: string;
    history: string;
    whatToSee: string[];
    whatToKnow: string[];
    narration: string | null;
    sourceIds: string[];
    /** Its point, when a page read gave it; never guessed. */
    location?: { lat: number; lng: number } | null;
    photo?: { url: string; credit: string; page: string | null } | null;
    /** The step told by Akoste's own voice (ADR 240): its MP3 and how long it lasts; none until it is made. */
    sound?: { url: string; seconds: number } | null;
  }[];
  /** Whether Akoste's voice still owes one of its steps a sound (ADR 241): the player asks again until it owes none. */
  voicing?: boolean;
  sources: { id: string; title: string; publisher: string | null; url: string; type: string }[];
  /** Shared with the travellers who keep the same card (ADR 242). */
  shared?: boolean;
  /** Taken from another trip's shared guide: the visit follows it. */
  taken?: boolean;
  /** Whether the reader may share it: they wrote it, and its visit was kept from a card. */
  mayShare?: boolean;
  /** The first name of who wrote it, for a guide taken; null for the trip's own. */
  author?: string | null;
  rating?: GuideRating;
  /** The reader's own stars, for a guide taken. */
  myStars?: number | null;
};
/** How a shared guide is rated by those who took it (ADR 242). */
export type GuideRating = { average: number | null; count: number };
/** A guide others shared of the same card, offered to a visit with none (GET /trips/{id}/visits/{visitId}/shared-guides). */
export type SharedGuideCard = {
  guideId: string;
  language: string;
  title: string;
  steps: number;
  minutes: number;
  voiced: boolean;
  author: string | null;
  rating: GuideRating;
};
export type Suggestion = {
  id: string;
  stageId: string;
  title: string;
  kind?: string;
  day: string | null;
  time: string | null;
  place: Place | null;
  note: string | null;
  url: string | null;
  reason?: string | null;
  suggestedBy: string;
  assistant: string | null;
};
export type Member = {
  accountId: string;
  name: string | null;
  owner: boolean;
  /** Where they set out from to reach the first stage, and where they go after the last: their own (the storm journey-ends). */
  startPlace?: Place | null;
  startMode?: string | null;
  startTime?: string | null;
  endPlace?: Place | null;
  endMode?: string | null;
  endTime?: string | null;
};
/** How a member travels to the trip and back (the storm journey-ends). */
export const JOURNEY_MODES = ['car', 'train', 'plane', 'bus', 'boat', 'bike', 'walk'] as const;
/** A way of travelling as a route answers it (driving, cycling, walking), as the trip says it. */
export const MODE_OF_ROUTE: Record<string, string> = { driving: 'car', cycling: 'bike', walking: 'walk' };
/** The icon of each way of travelling, on the steps of the journey there and back. */
export const MODE_ICONS: Record<string, string> = {
  car: 'M5 17H3v-5l2-5h14l2 5v5h-2M5 12h14M7 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0Zm6 0a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  train:
    'M6 3h12a2 2 0 0 1 2 2v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V5a2 2 0 0 1 2-2ZM4 11h16M12 3v8M8 22l2-4M16 22l-2-4M8 15h.01M16 15h.01',
  plane:
    'M17.8 19.2 16 11l3.5-3.5a2.1 2.1 0 0 0-3-3L13 8 4.8 6.2l-1.6 1.6L10 11.5 7 14.5H4.5L3 16l4 1.5L8.5 21.5 10 20v-2.5l3-3 3.7 6.8Z',
  bus: 'M6 3h12a2 2 0 0 1 2 2v12H4V5a2 2 0 0 1 2-2ZM4 11h16M7 21v-4M17 21v-4M8 14h.01M16 14h.01',
  boat: 'M2 20c2 1 4 1 6 0s4-1 6 0 4 1 6 0M4 17l-1-5h18l-1 5M6 12V7h12v5M12 7V3',
  bike: 'M5.5 17.5a3.5 3.5 0 1 0 0-.01M18.5 17.5a3.5 3.5 0 1 0 0-.01M15 6h2l3 11.5M5.5 17.5 9 10h7l-3.5 7.5M9 10 8 7H6',
  walk: 'M13 4a1.5 1.5 0 1 0 0-.01M9 21l3-6 3 3v4M7 12l3-4 4 1 3 4M12 15l-1-5',
};
/**
 * How the one reading comes to the trip and leaves it, as they said it, each part null until then; a place they have not said is
 * their passport's city (`home`), marked as such, until they say otherwise.
 */
export type JourneyEnds = {
  startPlace: Place | null;
  startMode: string | null;
  startTime: string | null;
  startFromPassport: boolean;
  endPlace: Place | null;
  endMode: string | null;
  endTime: string | null;
  endFromPassport: boolean;
};
export const endsOf = (trip: Trip, me: string | null, home: Place | null = null): JourneyEnds => {
  const member = me ? trip.members.find(m => m.accountId === me) : undefined;
  const start = member?.startPlace ?? null;
  const end = member?.endPlace ?? null;
  return {
    startPlace: start ?? home,
    startMode: member?.startMode ?? null,
    startTime: member?.startTime ?? null,
    startFromPassport: !start && !!home,
    endPlace: end ?? home,
    endMode: member?.endMode ?? null,
    endTime: member?.endTime ?? null,
    endFromPassport: !end && !!home,
  };
};
/** The whole trip's route, from where the one reading sets out, through its stages, to where they go after; null under two places. */
export const journeyOf = (trip: Trip, ends: Pick<JourneyEnds, 'startPlace' | 'endPlace'>): string | null => {
  const places = [ends.startPlace, ...trip.stages.map(stage => stage.place), ends.endPlace].filter(Boolean);
  return places.length > 1 ? through(places) : null;
};
export type Trip = {
  id: string;
  name: string;
  from: string;
  to: string;
  ownerId: string;
  invitation: string;
  members: Member[];
  stages: Stage[];
  visits: Visit[];
  suggestions?: Suggestion[];
  /** Each member's review of the trip, from its last day on (the storm trip-review); a member with none is not in it. */
  reviews?: TripReviewOf[];
  /** The public link's key, when a member shared the trip; null when not shared. */
  share?: { key: string } | null;
};
export type TripReviewOf = { accountId: string; rating: number; comment: string | null; at: string };
export type TripSummary = {
  id: string;
  name: string;
  from: string;
  to: string;
  stages: number;
  visits: number;
  members: number;
};

// Each kind of visit its icon (the trips storm): the same as the assistant's view of the trip.
export const KIND_ICONS: Record<string, string> = {
  meal: 'M7 2v20M4 2v6a3 3 0 0 0 6 0V2M17 2c-2 2-3 5-3 8h3v12',
  walk: 'M4 16v-2.4C4 11.5 3 10.5 3 8c0-2.7 1.5-6 4.5-6C9.4 2 10 3.8 10 5.5c0 3.1-2 5.7-2 8.7V16a2 2 0 1 1-4 0ZM20 20v-2.4c0-2.1 1-3.1 1-5.6 0-2.7-1.5-6-4.5-6C14.6 6 14 7.8 14 9.5c0 3.1 2 5.7 2 8.7V20a2 2 0 1 0 4 0ZM16 17h4M4 13h4',
  culture: 'M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2l8 5H4Z',
  nature: 'm8 3 4 8 5-5 5 15H2L8 3Z',
  activity:
    'M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2ZM13 5v2M13 17v2M13 11v2',
  shopping: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4ZM3 6h18M16 10a4 4 0 0 1-8 0',
  transport: 'M5 17h14v-5l-2-5H7l-2 5ZM5 12h14M7 17v2M17 17v2',
  other: 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0ZM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
};
export const PIN_ICON = 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0ZM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z';
export const RESERVATIONS = ['none', 'needed', 'booked'] as const;

export const isKind = (kind: unknown): kind is string => (KINDS as readonly unknown[]).includes(kind);
export const kindOf = (visit: { kind?: string }): string => (isKind(visit.kind) ? visit.kind : 'other');

/** `one` or `many` of a pair of words, with `{n}`. */
export const plural = (n: number, [one, many]: [string, string]): string =>
  (n > 1 ? many : one).replace('{n}', String(n));

/** Every day from `from` to `to`, both counted. */
export const daysOf = (from: string, to: string): string[] => {
  const days: string[] = [];
  for (let d = from; d <= to && days.length < 400; d = addDays(d, 1)) days.push(d);
  return days;
};

export const located = (place: Place | null | undefined): place is Place & { lat: number; lng: number } =>
  !!place && Number.isFinite(place.lat) && Number.isFinite(place.lng);

/** The longest walk worth proposing between two visits, in minutes; further, another way is more likely. */
export const WALK_AT_MOST_MINUTES = 40;

/**
 * About how many minutes one walks from a place to another (the owner, 31 December 2026): the distance as the crow flies, a third
 * longer for the streets, at 4.5 km an hour. Null when either has no point, when they are the same place, or when the walk would
 * take longer than is reasonable.
 */
export const walkMinutes = (from: Place | null | undefined, to: Place | null | undefined): number | null => {
  if (!located(from) || !located(to)) return null;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(to.lat - from.lat);
  const dLng = rad(to.lng - from.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLng / 2) ** 2;
  const km = 2 * 6371 * Math.asin(Math.sqrt(h));
  if (km < 0.05) return null;
  const minutes = Math.max(1, Math.round(((km * 1.3) / 4.5) * 60));
  return minutes <= WALK_AT_MOST_MINUTES ? minutes : null;
};

/** The way on foot to a place, from where the person is. */
export const walkingTo = (to: string): string => `${directions(null, to)}&travelmode=walking`;

// A route on a map (the same address as a search's journey): from a place to another, or to a place from where the person is.
export const pointOf = (place: Place | null | undefined): string | null | undefined =>
  located(place) ? `${place.lat},${place.lng}` : place && place.name;

export const directions = (from: string | null | undefined, to: string): string =>
  `https://www.google.com/maps/dir/?api=1${from ? `&origin=${encodeURIComponent(from)}` : ''}&destination=${encodeURIComponent(to)}`;

/** A route through several places in turn: the first the origin, the last the destination, at most 9 in between. */
export const through = (places: (Place | null | undefined)[]): string | null => {
  const stops = places.map(pointOf).filter(Boolean) as string[];
  if (!stops.length) return null;
  if (stops.length === 1) return directions(null, stops[0]);
  const [origin, ...rest] = stops;
  const destination = rest.pop() as string;
  const between = rest.slice(0, 9);
  return (
    directions(origin, destination) + (between.length ? `&waypoints=${encodeURIComponent(between.join('|'))}` : '')
  );
};

export const stagesOn = (trip: Trip, d: string) =>
  trip.stages.filter(stage => stage.checkIn <= d && d < stage.checkOut);
export const arrivals = (trip: Trip, d: string) => trip.stages.filter(stage => stage.checkIn === d);
export const departures = (trip: Trip, d: string) => trip.stages.filter(stage => stage.checkOut === d);

/**
 * A day of the trip, as plan_trip answers it to the assistant's view (ADR 187): its route, from the stage it starts at (the one
 * left that day, else the one slept at) through its visits in the day's order (by their time, those with none after) to the
 * stage it ends at (the one slept at that night, else its last visit), and the points of its map whose coordinates are known. On
 * its first day, the one reading sets out from their own start place; on its last, they go on to their own end place (the storm
 * journey-ends): the day then has its route and its map even with no visit.
 */
export const dayPlan = (
  trip: Trip,
  d: string,
  ends: Pick<JourneyEnds, 'startPlace' | 'endPlace'> = { startPlace: null, endPlace: null },
): { route: string | null; points: ItineraryPoint[] } => {
  const stops = trip.visits
    .filter(v => v.day === d && pointOf(v.place))
    .sort((a, b) => (a.time ? 0 : 1) - (b.time ? 0 : 1) || (a.time || '').localeCompare(b.time || ''));
  const from = d === trip.from ? ends.startPlace : null;
  const to = d === trip.to ? ends.endPlace : null;
  if (!stops.length && !from && !to) return { route: null, points: [] };
  const left = trip.stages.find(s => s.checkOut === d);
  const slept = trip.stages.find(s => s.checkIn <= d && d < s.checkOut);
  const start = left || slept;
  const route = through(
    [from || (start && start.place), ...stops.map(v => v.place), to || (slept && slept.place)].filter(Boolean),
  );
  const atStages = [from ? null : start, slept].filter((s, i, all): s is Stage => !!s && all.indexOf(s) === i);
  const pin = (place: Place | null, kind: 'start' | 'end'): ItineraryPoint[] =>
    place && located(place) ? [{ n: null, label: place.name, kind, latitude: place.lat, longitude: place.lng }] : [];
  const points: ItineraryPoint[] = [
    ...pin(from, 'start'),
    ...atStages
      .filter(s => located(s.place))
      .map(s => ({
        n: null,
        label: s.place.name,
        kind: 'stage',
        latitude: s.place.lat as number,
        longitude: s.place.lng as number,
      })),
    ...stops.flatMap((v, i) =>
      located(v.place)
        ? [{ n: i + 1, label: v.title, kind: kindOf(v), latitude: v.place.lat, longitude: v.place.lng }]
        : [],
    ),
    ...pin(to, 'end'),
  ];
  return { route: points.length || route ? route : null, points };
};

/** A stage has where to sleep: an Akoste booking that holds, or nights said booked elsewhere. */
export const housed = (stage: Stage): boolean =>
  (!!stage.booking && !stage.booking.cancelled) || !!stage.bookedElsewhere;

/** The search for a stay at a stage: its place and its nights, for the search page to open on. */
export const stayUrl = (stage: Stage): string =>
  `../search/?city=${encodeURIComponent(stage.place.name)}&checkIn=${stage.checkIn}&checkOut=${stage.checkOut}`;

/** The nights of the trip no stage covers, in order (a night is the day it starts). */
export const uncoveredNights = (trip: Trip): string[] =>
  daysOf(trip.from, trip.to)
    .slice(0, -1)
    .filter(d => !stagesOn(trip, d).length);

/** The stage to add next: from the first night no stage covers to the next stage's arrival (or the trip's end). */
export const nextStageDates = (trip: Trip): { checkIn: string; checkOut: string } => {
  const first = uncoveredNights(trip)[0];
  if (!first) return { checkIn: trip.from, checkOut: trip.to };
  const after = trip.stages
    .map(s => s.checkIn)
    .filter(d => d > first)
    .sort()[0];
  return { checkIn: first, checkOut: after || trip.to };
};

/** The stages with nothing planned yet on their days, arrival and departure included, in the trip's order. */
export const idleStages = (trip: Trip): Stage[] =>
  trip.stages.filter(s => !trip.visits.some(v => s.checkIn <= v.day && v.day <= s.checkOut));

/**
 * Where the trip stands, step by step, in the order a trip is prepared: the stages (every night has one), where each one sleeps,
 * what to do at each, and the group invited. Each step is done, the one to do now (the first not done), or to come.
 */
export type StepKey = 'stages' | 'stays' | 'activities' | 'group';
export type TripStep = { key: StepKey; done: boolean };
export const stepsOf = (trip: Trip): TripStep[] => {
  const some = trip.stages.length > 0;
  return [
    { key: 'stages', done: some && !uncoveredNights(trip).length },
    { key: 'stays', done: some && trip.stages.every(housed) },
    { key: 'activities', done: some && !idleStages(trip).length },
    { key: 'group', done: trip.members.length > 1 },
  ];
};

/** The stage a day is spent at: the one slept at that night, else the one left that day. */
export const stageOn = (trip: Trip, d: string): Stage | null => stagesOn(trip, d)[0] || departures(trip, d)[0] || null;

/** The visits during a stage, arrival and departure days included, in the order of the plan. */
export const visitsAt = (trip: Trip, stage: Stage): Visit[] =>
  trip.visits
    .filter(v => stage.checkIn <= v.day && v.day <= stage.checkOut)
    .sort((a, b) => a.day.localeCompare(b.day) || (a.time || '').localeCompare(b.time || ''));
