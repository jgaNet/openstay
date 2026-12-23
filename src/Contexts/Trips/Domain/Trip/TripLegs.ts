import { kilometresApart } from './LocalEvents';

/** How a leg between two stages is travelled (ADR 229). */
export const LEG_MODES = ['driving', 'cycling', 'walking', 'transit'] as const;
export type LegMode = (typeof LEG_MODES)[number];

/** A point of the map, in degrees. */
export interface LegPoint {
  lat: number;
  lng: number;
}

/**
 * A leg of a journey, from a stage to the next (ADR 229): its distance in kilometres and its duration in minutes, the mode it is
 * travelled by, where the figures come from, and whether they are estimated. A leg with a point unknown has neither figure.
 */
export interface TripLeg {
  distanceKm: number | null;
  minutes: number | null;
  mode: LegMode;
  /** `openrouteservice` when a route service answered; `crowFlies` when Akoste estimated it from the distance as the crow flies. */
  source: 'openrouteservice' | 'crowFlies';
  estimated: boolean;
}

/**
 * How a crow-flies distance is stretched to the way travelled, and the average speed on it, by mode: an estimate, said so, never a
 * route. The roads wind about a third longer than the straight line; a train or a coach about as much, at a road's pace once its
 * stops and changes are counted.
 */
const ESTIMATE: Record<LegMode, { detour: number; kmh: number }> = {
  driving: { detour: 1.3, kmh: 70 },
  cycling: { detour: 1.2, kmh: 15 },
  walking: { detour: 1.2, kmh: 4.5 },
  transit: { detour: 1.3, kmh: 60 },
};

/** A leg estimated from the distance as the crow flies (ADR 229): rounded to the kilometre and up to the next five minutes. */
export function estimatedLeg(from: LegPoint | null, to: LegPoint | null, mode: LegMode): TripLeg {
  if (!from || !to) return { distanceKm: null, minutes: null, mode, source: 'crowFlies', estimated: true };
  const { detour, kmh } = ESTIMATE[mode];
  const distanceKm = Math.round(kilometresApart(from, to) * detour);
  const minutes = Math.max(5, Math.ceil(((distanceKm / kmh) * 60) / 5) * 5);
  return { distanceKm, minutes, mode, source: 'crowFlies', estimated: true };
}

/** Whether a value is a point of the map: a latitude within ±90 and a longitude within ±180. */
export function isLegPoint(value: unknown): value is LegPoint {
  const point = value as LegPoint | null;
  return (
    typeof point?.lat === 'number' &&
    typeof point?.lng === 'number' &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lng) <= 180
  );
}
