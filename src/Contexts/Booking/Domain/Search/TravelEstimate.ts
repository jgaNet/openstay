import { TravelMode } from './Search';

/**
 * What an estimated journey advises a traveller to check, from the settings the listing's host declared (ADR 178):
 * - `Mountains`: mountain roads wind and climb, and snow may close or slow them in winter;
 * - `Island`: a bridge or a ferry may be on the way, with its own times and waits;
 * - `Water`: a bay, a lake or a river may have to be gone around;
 * - `City`: traffic and parking in a town take longer than the distance says.
 */
export const TRAVEL_ADVICE = ['Mountains', 'Island', 'Water', 'City'] as const;
export type TravelAdvice = (typeof TRAVEL_ADVICE)[number];

/** An estimated journey: its minutes and what to check about it. */
export interface TravelEstimate {
  minutes: number;
  advice: TravelAdvice[];
}

/** A road mode's estimate: its speed in km/h, the minutes to set off and arrive (parking), and how much longer a road is than a line. */
const ROADS: Record<Exclude<TravelMode, 'transit'>, { speed: number; overhead: number }> = {
  driving: { speed: 65, overhead: 5 },
  cycling: { speed: 15, overhead: 0 },
  walking: { speed: 4.5, overhead: 0 },
};
const DETOUR = 1.3;

/** Each advice: the settings that call for it, how much longer the road is, and how much slower it goes. */
const SURROUNDINGS: { advice: TravelAdvice; settings: string[]; detour: number; slower: number }[] = [
  { advice: 'Mountains', settings: ['mountains', 'ski-resort', 'ski-slopes-nearby', 'mountain-view', 'chalet'], detour: 1.6, slower: 0.65 },
  { advice: 'Island', settings: ['island'], detour: 1.3, slower: 1 },
  { advice: 'Water', settings: ['seaside', 'beachfront', 'sea-view', 'lakeside', 'lake-view', 'riverside', 'boat'], detour: 1.45, slower: 1 },
  { advice: 'City', settings: ['city', 'city-centre', 'historic-district'], detour: 1.3, slower: 0.6 },
]; // prettier-ignore

/** The surroundings of a listing that bear on a journey by this mode: traffic and parking in a town only by car. */
function surroundingsOf(settings: readonly string[], mode: TravelMode) {
  return SURROUNDINGS.filter(
    each => (mode === 'driving' || each.advice !== 'City') && each.settings.some(setting => settings.includes(setting)),
  );
}

/** What to check on a journey to a listing by this mode, from the settings its host declared, whoever timed it. */
export function adviceOf(settings: readonly string[], mode: TravelMode): TravelAdvice[] {
  return surroundingsOf(settings, mode).map(each => each.advice);
}

/**
 * A journey by road estimated from the straight line, when no service times it (ADR 178): the distance made 30 % longer, at the mode's
 * usual speed, plus five minutes to set off and park by car. The listing's settings lengthen it where the road is known to be longer
 * or slower — mountains (60 % longer and a third slower), a coast, a lake or a river (45 % longer), a town by car (40 % slower) — and
 * each says what to check; the longest detour and the slowest pace apply.
 */
export function estimateJourney(
  km: number,
  mode: Exclude<TravelMode, 'transit'>,
  settings: readonly string[],
): TravelEstimate {
  const found = surroundingsOf(settings, mode);
  const detour = Math.max(DETOUR, ...found.map(each => each.detour));
  const slower = Math.min(1, ...found.map(each => each.slower));
  const { speed, overhead } = ROADS[mode];
  return {
    minutes: Math.max(1, Math.ceil(overhead + (km * detour * 60) / (speed * slower) - 1e-9)),
    advice: found.map(each => each.advice),
  };
}

const DIRECTIONS_MODES: Record<TravelMode, string> = {
  driving: 'driving',
  cycling: 'bicycling',
  walking: 'walking',
  transit: 'transit',
};

/**
 * The way to a listing on Google Maps, to time it to the minute (ADR 178): a link from the journey's start, by the journey's mode, to
 * where anyone reads the listing to be. A home whose host keeps its exact place to the travellers who booked (a point moved by up
 * to `withinMetres`) is linked to its surroundings only, the point rounded to a hundredth of a degree (about a kilometre), so the
 * route never leads to its door; an exact point (a hotel's unit) is linked as it is. Nothing is asked of Google until the link is opened.
 */
export function directionsLink(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number; withinMetres?: number },
  mode: TravelMode,
): string {
  const point = (p: { latitude: number; longitude: number }, digits: number) =>
    `${p.latitude.toFixed(digits)},${p.longitude.toFixed(digits)}`;
  const destination = point(to, to.withinMetres ? 2 : 5);
  return `https://www.google.com/maps/dir/?api=1&origin=${point(from, 5)}&destination=${destination}&travelmode=${DIRECTIONS_MODES[mode]}`;
}
