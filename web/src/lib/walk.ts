/**
 * The walk (ADR 245), what the page decides from where the walker is: which place to tell (within 50 metres, not heard yet), which
 * to point to next (the nearest not heard yet), and how to say its direction. Pure: the page gives the points.
 */

import type { Place, VisitGuideSummary } from '@web/lib/trip';

export type Point = { lat: number; lng: number };

/** A place a walk may tell: a site Akoste knows (`site`), or a visit of the walker's trip that has a guide (`visit`). */
export type WalkPlace = {
  id: string;
  title: string;
  kind: 'site' | 'visit';
  point: Point;
  summary: string | null;
  /** For a visit: its trip, to read its guide. */
  tripId?: string;
  /** For a visit: its guide, offered whole once the walker is there. */
  guide?: VisitGuideSummary;
  /** For a visit: its place, whose map a step of its guide without a point of its own shows. */
  place?: Place | null;
};

/** How near a place must be to be told. */
export const TELL_METRES = 50;
/** How near a place must come for the phone to vibrate, once, before it is told. */
export const NEAR_METRES = 150;
/** How far a next place may be pointed to. */
export const NEXT_METRES = 1500;
/** How far the walker goes before the places around are asked again. */
export const ASK_AGAIN_METRES = 500;

const rad = Math.PI / 180;

/** The distance in metres between two points. */
export function metres(a: Point, b: Point): number {
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** The bearing from `a` to `b`, in degrees from the north, clockwise (0 to 360). */
export function bearing(a: Point, b: Point): number {
  const y = Math.sin((b.lng - a.lng) * rad) * Math.cos(b.lat * rad);
  const x =
    Math.cos(a.lat * rad) * Math.sin(b.lat * rad) -
    Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lng - a.lng) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

/** The place come near, not heard nor felt yet: the phone vibrates for it (the owner, 2 January 2027). */
export function placeNear(
  places: WalkPlace[],
  at: Point,
  heard: ReadonlySet<string>,
  felt: ReadonlySet<string>,
): WalkPlace | null {
  const near = places
    .filter(p => !heard.has(p.id) && !felt.has(p.id))
    .map(p => ({ p, d: metres(at, p.point) }))
    .filter(x => x.d <= NEAR_METRES)
    .sort((a, b) => a.d - b.d);
  return near[0]?.p ?? null;
}

/** The place to tell now: the nearest within 50 metres not heard yet, a visit with a guide before a site at the same spot. */
export function placeToTell(places: WalkPlace[], at: Point, heard: ReadonlySet<string>): WalkPlace | null {
  const near = places
    .filter(p => !heard.has(p.id))
    .map(p => ({ p, d: metres(at, p.point) }))
    .filter(x => x.d <= TELL_METRES)
    .sort((a, b) => (a.p.kind === b.p.kind ? a.d - b.d : a.p.kind === 'visit' ? -1 : 1));
  return near[0]?.p ?? null;
}

export type Ahead = { place: WalkPlace; metres: number; bearing: number };

/** The places ahead: those not heard yet, beyond 50 metres and within a kilometre and a half, the nearest first. */
export function placesAhead(places: WalkPlace[], at: Point, heard: ReadonlySet<string>): Ahead[] {
  return places
    .filter(p => !heard.has(p.id))
    .map(p => ({ place: p, metres: metres(at, p.point), bearing: bearing(at, p.point) }))
    .filter(x => x.metres > TELL_METRES && x.metres <= NEXT_METRES)
    .sort((a, b) => a.metres - b.metres);
}

/**
 * The place to point to next: the one the walker chose among those ahead (the owner, 2 January 2027: « une liste À suivre »), as
 * long as it is not heard yet, else the nearest ahead; with its distance and bearing.
 */
export function nextPlace(
  places: WalkPlace[],
  at: Point,
  heard: ReadonlySet<string>,
  chosen?: string | null,
): Ahead | null {
  const picked = chosen && !heard.has(chosen) ? places.find(p => p.id === chosen) : undefined;
  if (picked) {
    const away = metres(at, picked.point);
    if (away > TELL_METRES) return { place: picked, metres: away, bearing: bearing(at, picked.point) };
  }
  return placesAhead(places, at, heard)[0] ?? null;
}

const WORDS = {
  fr: {
    ahead: 'droit devant',
    right: 'sur votre droite',
    behind: 'derrière vous',
    left: 'sur votre gauche',
    compass: [
      'au nord',
      'au nord-est',
      'à l’est',
      'au sud-est',
      'au sud',
      'au sud-ouest',
      'à l’ouest',
      'au nord-ouest',
    ],
    next: (d: string, where: string, title: string) => `À ${d} ${where}, ${title}.`,
    metres: (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${m} mètres`),
  },
  en: {
    ahead: 'straight ahead',
    right: 'on your right',
    behind: 'behind you',
    left: 'on your left',
    compass: [
      'to the north',
      'to the north-east',
      'to the east',
      'to the south-east',
      'to the south',
      'to the south-west',
      'to the west',
      'to the north-west',
    ],
    next: (d: string, where: string, title: string) => `${d} ${where}, ${title}.`,
    metres: (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} metres`),
  },
};

/**
 * Where a place is, said to the walker: on their left, right, ahead or behind when their heading is known (they are moving), by the
 * compass otherwise.
 */
export function directionOf(bearingTo: number, heading: number | null, lang: 'fr' | 'en'): string {
  const w = WORDS[lang];
  if (heading == null || !Number.isFinite(heading)) return w.compass[Math.round(bearingTo / 45) % 8]!;
  const turn = (bearingTo - heading + 360) % 360;
  if (turn < 45 || turn >= 315) return w.ahead;
  if (turn < 135) return w.right;
  if (turn < 225) return w.behind;
  return w.left;
}

/** The sentence that points to the next place, its distance rounded to 10 metres. */
export function sayNext(
  next: { place: WalkPlace; metres: number; bearing: number },
  heading: number | null,
  lang: 'fr' | 'en',
): string {
  const w = WORDS[lang];
  const rounded = next.metres >= 1000 ? next.metres : Math.max(10, Math.round(next.metres / 10) * 10);
  return w.next(w.metres(rounded), directionOf(next.bearing, heading, lang), next.place.title);
}

/** What is told of a place: its title and its summary, cut at a sentence near 600 characters so a telling lasts under a minute. */
export function tellingOf(place: Pick<WalkPlace, 'title' | 'summary'>): string {
  const summary = (place.summary ?? '').replace(/\s+/g, ' ').trim();
  if (!summary) return `${place.title}.`;
  if (summary.length <= 600) return `${place.title}. ${summary}`;
  const cut = summary.slice(0, 600);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return `${place.title}. ${end > 200 ? cut.slice(0, end + 1) : `${cut.trim()}…`}`;
}

// The way to the next place, drawn in the walk (ADR 247): a route on foot from OpenStreetMap's routing service, and what the
// page shows of it as the walker goes — the next turn and how far it is, and whether they left the way.

/** A turn of the way: where it is, what to do there, on which street. */
export type RouteStep = {
  at: Point;
  type: string;
  modifier: string | null;
  name: string;
  /** The point of the line nearest the turn: a turn is ahead while the walker is before it on the line. */
  index: number;
};

/**
 * A way on foot: its line, how long, how many minutes, its turns, and how far from its start the walker was when it was asked (the
 * service starts it on the nearest path, which may be across a square).
 */
export type WalkRoute = { line: Point[]; metres: number; seconds: number; steps: RouteStep[]; slack: number };

/** How far from the way the walker has left it, and the way is asked again. */
export const OFF_ROUTE_METRES = 40;

/** The point of `line` nearest `at`. */
export function nearestIndex(line: Point[], at: Point): number {
  let best = 0;
  let bestMetres = Infinity;
  line.forEach((point, index) => {
    const d = metres(point, at);
    if (d < bestMetres) {
      best = index;
      bestMetres = d;
    }
  });
  return best;
}

/** How far `at` is from the line, to its nearest segment. */
export function fromLine(line: Point[], at: Point): number {
  if (line.length === 1) return metres(line[0], at);
  // Near enough to be flat: metres east and north of `at`.
  const x = (p: Point) => (p.lng - at.lng) * rad * 6371000 * Math.cos(at.lat * rad);
  const y = (p: Point) => (p.lat - at.lat) * rad * 6371000;
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay, bx, by] = [x(line[i - 1]), y(line[i - 1]), x(line[i]), y(line[i])];
    const [dx, dy] = [bx - ax, by - ay];
    const t = dx || dy ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/** What the service answers, as the page keeps it; `from`, where the walker asked it from. */
export function routeOf(answer: unknown, from?: Point): WalkRoute | null {
  const route = (answer as { code?: string; routes?: unknown[] })?.routes?.[0] as
    | {
        distance: number;
        duration: number;
        geometry: { coordinates: [number, number][] };
        legs: {
          steps: { name: string; maneuver: { location: [number, number]; type: string; modifier?: string } }[];
        }[];
      }
    | undefined;
  if (!route?.geometry?.coordinates?.length) return null;
  const line = route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
  const steps = route.legs
    .flatMap(leg => leg.steps)
    .map(step => {
      const at = { lat: step.maneuver.location[1], lng: step.maneuver.location[0] };
      return {
        at,
        type: step.maneuver.type,
        modifier: step.maneuver.modifier ?? null,
        name: step.name,
        index: nearestIndex(line, at),
      };
    });
  return { line, metres: route.distance, seconds: route.duration, steps, slack: from ? fromLine(line, from) : 0 };
}

/** Whether the walker has left the way: farther from it than they were when it was asked, by more than 40 metres. */
export function offRoute(route: WalkRoute, at: Point): boolean {
  return fromLine(route.line, at) > route.slack + OFF_ROUTE_METRES;
}

/** The next turn ahead of the walker and how far it is; the arrival once no turn is left. */
export function nextTurn(route: WalkRoute, at: Point): { step: RouteStep; metres: number } | null {
  const here = nearestIndex(route.line, at);
  const step = route.steps.find(s => s.type !== 'depart' && s.index > here) ?? route.steps[route.steps.length - 1];
  return step ? { step, metres: metres(at, step.at) } : null;
}

const SAY = {
  fr: {
    arrive: 'Vous arrivez',
    straight: 'Continuez tout droit',
    left: 'Tournez à gauche',
    right: 'Tournez à droite',
    slightLeft: 'Prenez légèrement à gauche',
    slightRight: 'Prenez légèrement à droite',
    sharpLeft: 'Tournez franchement à gauche',
    sharpRight: 'Tournez franchement à droite',
    uturn: 'Faites demi-tour',
    roundabout: 'Au rond-point, continuez',
    on: (what: string, street: string) => `${what} sur ${street}`,
    along: (street: string) => `Continuez sur ${street}`,
    in: (m: number) => `Dans ${m} m`,
  },
  en: {
    arrive: 'You arrive',
    straight: 'Go straight on',
    left: 'Turn left',
    right: 'Turn right',
    slightLeft: 'Bear left',
    slightRight: 'Bear right',
    sharpLeft: 'Turn sharp left',
    sharpRight: 'Turn sharp right',
    uturn: 'Turn around',
    roundabout: 'At the roundabout, carry on',
    on: (what: string, street: string) => `${what} onto ${street}`,
    along: (street: string) => `Carry on along ${street}`,
    in: (m: number) => `In ${m} m`,
  },
};

/** What to do at a turn, in words: « Tournez à gauche sur Rue du Temple ». */
export function turnOf(step: Pick<RouteStep, 'type' | 'modifier' | 'name'>, lang: 'fr' | 'en'): string {
  const words = SAY[lang];
  if (step.type === 'arrive') return words.arrive;
  const what =
    step.type === 'roundabout' || step.type === 'rotary'
      ? words.roundabout
      : step.modifier === 'left'
        ? words.left
        : step.modifier === 'right'
          ? words.right
          : step.modifier === 'slight left'
            ? words.slightLeft
            : step.modifier === 'slight right'
              ? words.slightRight
              : step.modifier === 'sharp left'
                ? words.sharpLeft
                : step.modifier === 'sharp right'
                  ? words.sharpRight
                  : step.modifier === 'uturn'
                    ? words.uturn
                    : words.straight;
  if (!step.name) return what;
  return what === words.straight ? words.along(step.name) : words.on(what, step.name);
}

/** How far the turn is, in words rounded as a walker reads them: « Dans 80 m ». */
export function inMetres(m: number, lang: 'fr' | 'en'): string {
  return SAY[lang].in(m < 20 ? Math.max(5, Math.round(m / 5) * 5) : Math.round(m / 10) * 10);
}
