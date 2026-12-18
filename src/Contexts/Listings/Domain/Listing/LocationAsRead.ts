import { LocationDetails } from './Location';

/** A point, in degrees: what a location is read as. */
type Point = Pick<LocationDetails, 'latitude' | 'longitude'>;

/**
 * A listing's point as a reader is answered it (ADR 115): in degrees, and how far, in metres, the point its host set may lie from it.
 * `withinMetres` is 0 when the point answered is the point set.
 */
export interface LocationView {
  latitude: number;
  longitude: number;
  withinMetres: number;
  /** The postal code of the listing's address, to its host only (`null` when none was given); never answered to anyone else. */
  postalCode?: string | null;
}

/** A home is answered within this many metres of the point its host set (ADR 115). */
export const HOME_WITHIN_METRES = 100;

/** The nearest and the farthest a home's answered point is moved, in metres: inside HOME_WITHIN_METRES, with room for the rounding. */
const NEAREST_METRES = 20;
const FARTHEST_METRES = 90;

/** The metres in a degree of latitude, on the mean radius of the Earth (6 371 008.8 m). */
const METRES_PER_DEGREE = (6_371_008.8 * Math.PI) / 180;

/** The answered degrees keep six decimals: about a tenth of a metre. */
const DECIMALS = 1e6;

/**
 * The point as its host reads it, and anyone a unit of a room type: exactly where it was set, `withinMetres` 0 (ADR 115).
 */
export function exactLocation(point: Point): LocationView {
  return { latitude: point.latitude, longitude: point.longitude, withinMetres: 0 };
}

/**
 * The point of a listing as anyone but its host reads it (ADR 115). A unit of a room type is answered exactly: its point is its
 * establishment's, whose address is public. A home is answered moved from the point its host set by at most HOME_WITHIN_METRES,
 * by `movedPoint`, the same for the same listing every time.
 */
export function publicLocation(listingId: string, point: Point, unitOfARoomType: boolean): LocationView {
  if (unitOfARoomType) return exactLocation(point);
  return { ...movedPoint(listingId, point), withinMetres: HOME_WITHIN_METRES };
}

/**
 * The point moved in a direction and by a distance drawn from the listing's id alone: a pure function of the id and the point, so
 * that asking again, or from another search, answers the same point and never narrows the one set. The distance is between
 * NEAREST_METRES and FARTHEST_METRES; a point moved past a pole is moved the other way, and a longitude past ±180 wraps round.
 */
export function movedPoint(listingId: string, point: Point): Point {
  const bearing = 2 * Math.PI * unitFraction(`${listingId}#bearing`);
  const metres = NEAREST_METRES + (FARTHEST_METRES - NEAREST_METRES) * unitFraction(`${listingId}#distance`);

  const northward = (metres * Math.cos(bearing)) / METRES_PER_DEGREE;
  const latitude = Math.abs(point.latitude + northward) <= 90 ? point.latitude + northward : point.latitude - northward;

  const parallel = METRES_PER_DEGREE * Math.cos((point.latitude * Math.PI) / 180);
  const eastward = parallel < 1 ? 0 : (metres * Math.sin(bearing)) / parallel;
  const longitude = wrapped(point.longitude + eastward);

  return { latitude: rounded(latitude), longitude: rounded(wrapped(longitude)) };
}

/** A number in [0, 1) drawn from the text by FNV-1a, 32 bits: the same text, the same number. */
function unitFraction(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) / 0x1_0000_0000;
}

function wrapped(longitude: number): number {
  if (longitude > 180) return longitude - 360;
  if (longitude < -180) return longitude + 360;
  return longitude;
}

function rounded(degrees: number): number {
  return Math.round(degrees * DECIMALS) / DECIMALS;
}
