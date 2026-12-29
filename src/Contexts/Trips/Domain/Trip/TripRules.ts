import { Exception, IResult, Result } from '@Architecture/Domain';

import {
  BookedElsewhereInput,
  PlaceInput,
  StageBookedElsewhere,
  StageInput,
  TRIP_LIMITS,
  TripPlace,
  TripVisit,
  VISIT_KINDS,
  VISIT_RESERVATIONS,
  VisitGuide,
  VisitGuideInput,
  VisitInput,
  VisitKind,
  VisitHours,
  VisitReservation,
} from './DTOs';
import {
  InvalidProposal,
  InvalidStage,
  InvalidTripDates,
  InvalidTripName,
  InvalidVisit,
  TripTooLong,
  VisitOutsideItsHours,
} from './TripExceptions';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_MS = 86_400_000;

const PROPOSAL_ID = /^[A-Za-z0-9._:-]{1,200}$/;

/** A proposal's id, as its source names it (the storm fresh-proposals): 1 to 200 letters, digits, dots, colons, dashes or underscores. */
export function checkProposalId(id: string): IResult<string> {
  return PROPOSAL_ID.test(id)
    ? Result.ok(id)
    : Result.fail(new InvalidProposal('its id is 1 to 200 letters, digits or . : - _'));
}

/** Whether a text is a real day, YYYY-MM-DD. */
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** The number of days from one day to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** The day `days` after a day. */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** A trip's name: 1 to 120 characters, and not only spaces; kept trimmed. */
export function checkName(name: string): IResult<string> {
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= 120
    ? Result.ok(trimmed)
    : Result.fail(new InvalidTripName(name.length));
}

/** A trip's days: real days, the first not after the last, 60 days at most from one to the other. */
export function checkSpan(from: string, to: string): IResult<{ from: string; to: string }> {
  if (!isDay(from) || !isDay(to) || to < from) return Result.fail(new InvalidTripDates(String(from), String(to)));
  const days = daysBetween(from, to);
  if (days > TRIP_LIMITS.days) return Result.fail(new TripTooLong(days));
  return Result.ok({ from, to });
}

/** A time of day, HH:MM. */
export const isTimeOfDay = (time: unknown): time is string => typeof time === 'string' && TIME.test(time);

/** A place: a name of 1 to 120 characters, and coordinates that are real, both or neither. */
export function checkPlace(
  place: PlaceInput | null | undefined,
  refuse: (reason: string) => Exception,
): IResult<TripPlace> {
  if (!place || typeof place.name !== 'string') return Result.fail(refuse('a place has a name'));
  const name = place.name.trim();
  if (name.length < 1 || name.length > 120) return Result.fail(refuse('a place is named in 1 to 120 characters'));
  const lat = place.lat ?? null;
  const lng = place.lng ?? null;
  if ((lat === null) !== (lng === null)) return Result.fail(refuse('a place has both coordinates or neither'));
  if (lat !== null && lng !== null && (!(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180))) {
    return Result.fail(refuse('coordinates are a latitude within 90 and a longitude within 180 degrees'));
  }
  return Result.ok({ name, lat, lng });
}

/** A stage's place and dates: a named place and at least one night. */
export function checkStage(input: StageInput): IResult<StageInput & { place: TripPlace }> {
  const place = checkPlace(input.place, reason => new InvalidStage(reason));
  if (place.isFailure()) return Result.fail(place.error);
  if (!isDay(input.checkIn) || !isDay(input.checkOut)) return Result.fail(new InvalidStage('its days are YYYY-MM-DD'));
  if (input.checkOut <= input.checkIn) return Result.fail(new InvalidStage('it lasts one night or more'));
  return Result.ok({ place: place.data, checkIn: input.checkIn, checkOut: input.checkOut });
}

/** A visit's fields: a title, a real day, and what is optional about it, each as the storm says. */
export function checkVisit(input: VisitInput): IResult<Omit<TripVisit, 'id' | 'addedBy'>> {
  const fail = (reason: string) => Result.fail(new InvalidVisit(reason));
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (title.length < 1 || title.length > 120) return fail('its title is 1 to 120 characters');
  if (!isDay(input.day)) return fail('its day is YYYY-MM-DD');
  const kind = input.kind ?? 'other';
  if (!(VISIT_KINDS as readonly string[]).includes(kind)) return fail(`its kind is one of ${VISIT_KINDS.join(', ')}`);
  const time = input.time ?? null;
  if (time !== null && !TIME.test(time)) return fail('its time is HH:MM');
  const duration = input.duration ?? null;
  if (duration !== null && (!Number.isInteger(duration) || duration < 1 || duration > 1440)) {
    return fail('its duration is 1 to 1,440 minutes');
  }
  let place: TripPlace | null = null;
  if (input.place) {
    const checked = checkPlace(input.place, reason => new InvalidVisit(reason));
    if (checked.isFailure()) return Result.fail(checked.error);
    place = checked.data;
  }
  const note = input.note?.trim() ? input.note.trim() : null;
  if (note !== null && note.length > 2000) return fail('its note is at most 2,000 characters');
  const url = input.url?.trim() ? input.url.trim() : null;
  if (url !== null && !isWebLink(url)) return fail('its link is an http or https address');
  const reservation = input.reservation ?? 'none';
  if (!(VISIT_RESERVATIONS as readonly string[]).includes(reservation)) {
    return fail(`its reservation is one of ${VISIT_RESERVATIONS.join(', ')}`);
  }
  // A reference belongs to what was booked: a visit no longer booked keeps none.
  const given = reservation === 'booked' && input.reservationRef?.trim() ? input.reservationRef.trim() : null;
  if (given !== null && given.length > 120) return fail('its reservation reference is at most 120 characters');
  const window = checkWindow(input.window);
  if (window.isFailure()) return window;
  if (window.data && !fitsWindow(window.data, input.day, time))
    return Result.fail(new VisitOutsideItsHours(input.day, time));
  const guide = checkVisitGuide(input.guide);
  if (guide.isFailure()) return guide;
  return Result.ok({
    title,
    kind: kind as VisitKind,
    day: input.day,
    time,
    duration,
    place,
    note,
    url,
    reservation: reservation as VisitReservation,
    reservationRef: given,
    window: window.data,
    guide: guide.data,
  });
}

/** The most a visit's guide holds. */
export const VISIT_GUIDE_LIMITS = { steps: 20, title: 120, text: 3000, sources: 12, sourceTitle: 200, total: 30000 };

/**
 * A visit's guide: 1 to 20 steps in order, each a title and its text; 1 to 12 sources, each an http or https address, since what it
 * says is checked; 30,000 characters in all. Refused InvalidVisit, naming what is wrong; none when it is null or not given.
 */
export function checkVisitGuide(input: VisitGuideInput | null | undefined): IResult<VisitGuide | null> {
  if (input === undefined || input === null) return Result.ok(null);
  const fail = (reason: string) => Result.fail(new InvalidVisit(reason));
  const L = VISIT_GUIDE_LIMITS;
  const text = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/\r\n?/g, '\n') : '');
  if (!Array.isArray(input.steps) || input.steps.length < 1 || input.steps.length > L.steps)
    return fail(`its guide has 1 to ${L.steps} steps`);
  const steps = input.steps.map(step => ({ title: text(step?.title), text: text(step?.text) }));
  if (steps.some(step => step.title.length < 1 || step.title.length > L.title))
    return fail(`each step of its guide has a title of 1 to ${L.title} characters`);
  if (steps.some(step => step.text.length < 1 || step.text.length > L.text))
    return fail(`each step of its guide has a text of 1 to ${L.text} characters`);
  if (!Array.isArray(input.sources) || input.sources.length < 1 || input.sources.length > L.sources)
    return fail(`its guide names 1 to ${L.sources} sources, where what it says was checked`);
  const sources = input.sources.map(source => ({ title: text(source?.title) || null, url: text(source?.url) }));
  if (sources.some(source => !isWebLink(source.url)))
    return fail('each source of its guide is an http or https address');
  if (sources.some(source => (source.title?.length ?? 0) > L.sourceTitle))
    return fail(`each source of its guide has a title of at most ${L.sourceTitle} characters`);
  const total = steps.reduce((sum, step) => sum + step.title.length + step.text.length, 0);
  if (total > L.total) return fail(`its guide is at most ${L.total} characters`);
  return Result.ok({ steps, sources });
}

/** The days and hours a visit can be done in: 62 days at most, each once, in order, with hours HH:MM or unknown. */
function checkWindow(input: VisitHours[] | null | undefined): IResult<VisitHours[] | null> {
  if (input === undefined || input === null) return Result.ok(null);
  const fail = (reason: string) => Result.fail(new InvalidVisit(reason));
  if (!Array.isArray(input) || input.length < 1 || input.length > TRIP_LIMITS.window) {
    return fail(`the days it can be done on are 1 to ${TRIP_LIMITS.window}`);
  }
  const days: VisitHours[] = [];
  for (const each of input) {
    if (!each || !isDay(each.day)) return fail('the days it can be done on are YYYY-MM-DD');
    const opens = each.opens ?? null;
    const closes = each.closes ?? null;
    if ((opens !== null && !TIME.test(opens)) || (closes !== null && !TIME.test(closes))) {
      return fail('its hours are HH:MM');
    }
    if (days.length && days[days.length - 1].day >= each.day)
      return fail('the days it can be done on are in order, each once');
    days.push({ day: each.day, opens, closes });
  }
  return Result.ok(days);
}

/**
 * Whether a day and a time fit the days and hours a visit can be done in: the day is one of them, and the time, when there is one,
 * is within its hours that day: from its start to its end, past midnight when it ends before it starts, at its start when it has
 * no end. A day whose hours are unknown takes any time.
 */
export function fitsWindow(window: VisitHours[], day: string, time: string | null): boolean {
  const hours = window.find(each => each.day === day);
  if (!hours) return false;
  if (time === null || hours.opens === null) return true;
  if (hours.closes === null) return time === hours.opens;
  if (hours.opens <= hours.closes) return time >= hours.opens && time <= hours.closes;
  return time >= hours.opens || time <= hours.closes;
}

/** A stay booked elsewhere: a name, an address and a reference, each optional, each at most 200 characters; kept trimmed. */
export function checkBookedElsewhere(input: BookedElsewhereInput): IResult<StageBookedElsewhere> {
  const part = (value: string | null | undefined) => (typeof value === 'string' && value.trim() ? value.trim() : null);
  const kept = { name: part(input.name), address: part(input.address), reference: part(input.reference) };
  const long = Object.entries(kept).find(([, value]) => value !== null && value.length > 200);
  if (long) return Result.fail(new InvalidStage(`its ${long[0]} booked elsewhere is at most 200 characters`));
  return Result.ok(kept);
}

/** The most a stage's guide says. */
export const STAGE_GUIDE_MAX = 8000;

/** A stage's guide: its text trimmed, none when empty; longer than STAGE_GUIDE_MAX characters, refused InvalidStage. */
export function checkStageGuide(input: string | null): IResult<string | null> {
  const guide = typeof input === 'string' && input.trim() ? input.trim().replace(/\r\n?/g, '\n') : null;
  if (guide && guide.length > STAGE_GUIDE_MAX)
    return Result.fail(new InvalidStage(`its guide is at most ${STAGE_GUIDE_MAX} characters`));
  return Result.ok(guide);
}

function isWebLink(value: string): boolean {
  if (value.length > 2000) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
