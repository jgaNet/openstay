/**
 * A trip as plan_trip answers it to the assistant's view (ADR 135, ADR 179, ADR 187, ADR 188, ADR 191), the words the view says it
 * with, and what the view's components share: the stages' colours, the sky's icons, a day as the view writes it. Nothing here
 * reads the site's globals (window.Akoste, window.AKOSTE_UI): a view has none, and is given all of it by its document.
 */
import type { ViewTexts } from '@web/view/bridge';

import { addDays } from '@web/lib/agenda';

/** The colours of the stages, in turn (`.s0` … `.s7`): the calendar's, the stage's dot and its pin on the trip's map. */
export const STAGE_COLOURS = 8;
export const colourOf = (index: number): string => `s${index % STAGE_COLOURS}`;

export const nextDay = (day: string): string => addDays(day, 1);
export const asDate = (day: string): Date => new Date(`${day}T00:00:00Z`);

/** A day as the view writes it: short, with its weekday and its month, in the day's own calendar (« mer. 7 juil. »). */
export const shortDay = (day: string, locale: string): string =>
  asDate(day).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

// The sky and the sun, drawn as the kinds are: a word of the forecast its icon.
export const SKY_ICONS: Record<string, string> = {
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  partly:
    'M12 2v2M4.9 4.9l1.4 1.4M20 12h2M19.1 4.9l-1.4 1.4M15.9 12.6a4 4 0 0 0-6.8-4.1M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z',
  cloud: 'M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9Z',
  fog: 'M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2M16 17H7M17 21H9',
  rain: 'M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2M16 14v6M8 14v6M12 16v6',
  snow: 'M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2M8 15h.01M8 19h.01M12 17h.01M12 21h.01M16 15h.01M16 19h.01',
  storm: 'M19 16.9A5 5 0 0 0 18 7h-1.3A8 8 0 1 0 4 15.2M13 11l-4 6h6l-4 6',
  sunrise: 'M12 2v8M4.9 10.9l1.4 1.4M2 18h2M20 18h2M19.1 10.9l-1.4 1.4M22 22H2M8 6l4-4 4 4M16 18a4 4 0 0 0-8 0',
  sunset: 'M12 10V2M4.9 10.9l1.4 1.4M2 18h2M20 18h2M19.1 10.9l-1.4 1.4M22 22H2M16 6l-4 4-4-4M16 18a4 4 0 0 0-8 0',
};
export const SKY_OF: Record<string, string> = {
  clear: 'sun',
  partlyCloudy: 'partly',
  cloudy: 'cloud',
  fog: 'fog',
  drizzle: 'rain',
  rain: 'rain',
  freezingRain: 'rain',
  showers: 'rain',
  snow: 'snow',
  snowShowers: 'snow',
  thunderstorm: 'storm',
};
export const skyPath = (name: string | undefined): string => SKY_ICONS[name ?? ''] || SKY_ICONS.cloud;

/** A route on a map: the address plan_trip answers for each stage and each visit with a place, opened by the host. */
export const ROUTE_ICON = 'M3 11 22 2l-9 19-2-8-8-2Z';

// ---- What plan_trip answers. ----
export type PlannedPlace = { name: string; lat?: number | null; lng?: number | null };
export type PlannedOption = {
  id: string;
  title: string;
  city?: string | null;
  rating?: { overall: number; count: number } | null;
  currency?: string;
  photos?: { id?: string; url: string }[];
  total: number;
};
export type PlannedStage = {
  label: string;
  stageId?: string;
  place?: PlannedPlace;
  checkIn: string;
  checkOut: string;
  nights: number;
  widenedToKm?: number | null;
  widenedTo?: unknown;
  route?: string | null;
  options?: PlannedOption[];
  booking?: { id: string; cancelled: boolean; listingTitle?: string | null } | null;
  bookedElsewhere?: { name: string | null; address: string | null; reference: string | null } | null;
};
export type PlannedVisit = {
  id: string;
  title: string;
  kind?: string;
  day: string;
  time?: string | null;
  duration?: number | null;
  place?: PlannedPlace | null;
  note?: string | null;
  route?: string | null;
  reservation?: string;
  reservationRef?: string | null;
};
/** A point of a map: a stage (its house), a visit (its number in the day), a stage of the whole trip (its number). */
export type MapPin = { n: number | null; label: string; kind: string; lat: number; lng: number };
export type Tiles = { url: string; attribution?: string };
export type PlannedDay = { day: string; route?: string | null; points?: MapPin[] };
export type PlannedTrip = {
  trip?: { id: string; name: string } | null;
  today?: string;
  start?: string;
  end?: string;
  nights?: number;
  stages: PlannedStage[];
  visits?: PlannedVisit[];
  cheapest?: { total: number; currency: string } | null;
  keep?: unknown;
  map?: Tiles | null;
  days?: PlannedDay[];
  journey?: { route?: string | null; points?: MapPin[] } | null;
  now?: TripNow | null;
};
export type TripNow = {
  today: string;
  localTime?: string;
  timeZone?: string;
  weather?: {
    place?: string;
    days: { day: string; sky: string; minC: number; maxC: number; sunrise?: string; sunset?: string }[];
    hours?: { time: string; sky: string; temperatureC: number; rainChance?: number }[];
  } | null;
  payments?: { bookingId: string; listingTitle?: string; amount: number; currency: string; dueBy?: string | null }[];
  messages?: { conversationId: string; listingTitle?: string; unread: number }[];
  problems?: { kind: string; day: string; title?: string; time?: string | null; place?: string | null }[];
  stay?: TripStay | null;
  nextStay?: TripStay | null;
  departure?: { bookingId: string; listingTitle?: string; leaveBefore?: string | null } | null;
  visits?: (PlannedVisit & { past?: boolean })[];
  dayRoute?: string | null;
  nextStage?: { checkIn: string; route?: string | null; place: { name: string } } | null;
};
export type TripStay = {
  bookingId: string;
  listingTitle?: string;
  arrivesAt?: string | null;
  arrivingToday?: boolean;
  timeZone?: string;
  instructions?: string | null;
  localTips?: string | null;
  confirmable?: boolean;
};

/** The words of the trip's view, in the person's language. */
export interface TripWords extends ViewTexts {
  locale: string;
  photoMissing: string;
  noCover: string;
  coverOf: string;
  title: string;
  calendar: string;
  agenda: string;
  agendaNote: string;
  agendaEmpty: string;
  agendaAttach: string;
  agendaAttached: (title: string) => string;
  agendaRefused: (error: string) => string;
  agendaOtherTrip: (name: string) => string;
  agendaOverlap: string;
  journey: string;
  journeyRoute: (n: number) => string;
  journeyMap: (names: string[]) => string;
  trip: (from: string, to: string, nights: number, stages: number) => string;
  cheapest: (total: string) => string;
  incomplete: string;
  weekdays: string[];
  stage: (n: number, label: string) => string;
  dates: (from: string, to: string, nights: number) => string;
  none: string;
  widenedKm: (km: number) => string;
  widenedArea: string;
  noRating: string;
  quote: string;
  ask: (title: string, from: string, to: string) => string;
  asked: string;
  notAsked: string;
  booked: (title: string | null | undefined) => string;
  bookedElsewhere: (name: string | null | undefined) => string;
  resaNeeded: string;
  resaBooked: (ref: string | null | undefined) => string;
  bookingCancelled: string;
  visits: string;
  otherVisits: string;
  keep: string;
  keepAsk: string;
  nowTitle: string;
  nowAt: (day: string, time: string | undefined) => string;
  skies: Record<string, string>;
  range: (min: number, max: number) => string;
  sunrise: string;
  sunset: string;
  rainChance: (p: number) => string;
  weatherAt: (place: string) => string;
  weatherMissing: string;
  toSettle: string;
  payDue: (title: string, amount: string, by: string | null) => string;
  pay: string;
  payAsk: (title: string) => string;
  unread: (n: number, title: string) => string;
  read: string;
  readAsk: (title: string) => string;
  replyAsk: (title: string) => string;
  reply: string;
  hide: string;
  host: string;
  you: string;
  noMessages: string;
  all: (n: number) => string;
  pip: string;
  toBook: (title: string, time: string | null | undefined) => string;
  book: string;
  bookAsk: (title: string, day: string) => string;
  problem: Record<string, (day: string, place: string) => string>;
  tonight: string;
  tomorrow: string;
  arrivesFrom: (time: string) => string;
  instructions: string;
  tips: string;
  confirm: string;
  confirmAsk: (title: string) => string;
  leaving: (title: string, time: string | null | undefined) => string;
  leavingTitle: string;
  program: string;
  nothingLeft: string;
  dayRound: string;
  toNext: (place: string) => string;
  now: string;
  nowAsk: (name: string, today: string, where: { n: number; label: string } | null, titles: string[]) => string;
  prepareAsk: (name: string, from: string, to: string) => string;
  keepNote: string;
  visitsOn: (n: number) => string;
  allDay: string;
  route: string;
  routeFrom: (place: string) => string;
  routeTo: (place: string) => string;
  notOpened: string;
  dayRoute: string;
  dayMap: (names: string[]) => string;
  stageMore: string;
  stageAsk: (n: number, label: string, from: string, to: string, previous: string | null, titles: string[]) => string;
  visitMore: (title: string) => string;
  visitAsk: (title: string, place: string | null | undefined, day: string, time: string | null | undefined) => string;
  kinds: Record<string, string>;
  minutes: (m: number) => string;
}

/**
 * What the trip's components ask of where they are drawn: the words, a day as the view writes it, amounts, and the gestures that
 * go through the host — a request in the conversation (said sent or not), a route opened, a read beside, a command, the state kept.
 */
export interface TripHost {
  t: TripWords;
  long(day: string): string;
  money(minor: number, currency?: string): string;
  score(value: number): string;
  ask(text: string, context?: Record<string, unknown>): Promise<void>;
  open(url: string): Promise<void>;
  call<R = any>(name: string, args?: Record<string, unknown>): Promise<R | null>;
  command<R = any>(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ data?: R; refusal?: { error: string; message?: string } }>;
  status(text: string): void;
  remember(patch: Record<string, unknown>): void;
  state: Record<string, any>;
  displayMode: string;
  displayModes: string[];
  fullscreen(mode?: string): Promise<void>;
}
