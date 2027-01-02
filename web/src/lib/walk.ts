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

/** The place to tell now: the nearest within 50 metres not heard yet, a visit with a guide before a site at the same spot. */
export function placeToTell(places: WalkPlace[], at: Point, heard: ReadonlySet<string>): WalkPlace | null {
  const near = places
    .filter(p => !heard.has(p.id))
    .map(p => ({ p, d: metres(at, p.point) }))
    .filter(x => x.d <= TELL_METRES)
    .sort((a, b) => (a.p.kind === b.p.kind ? a.d - b.d : a.p.kind === 'visit' ? -1 : 1));
  return near[0]?.p ?? null;
}

/** The place to point to next: the nearest not heard yet within a kilometre and a half, with its distance and bearing. */
export function nextPlace(
  places: WalkPlace[],
  at: Point,
  heard: ReadonlySet<string>,
): { place: WalkPlace; metres: number; bearing: number } | null {
  const next = places
    .filter(p => !heard.has(p.id))
    .map(p => ({ place: p, metres: metres(at, p.point), bearing: bearing(at, p.point) }))
    .filter(x => x.metres > TELL_METRES && x.metres <= NEXT_METRES)
    .sort((a, b) => a.metres - b.metres);
  return next[0] ?? null;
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
