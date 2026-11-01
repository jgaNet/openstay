import { queryValue, requireNumber, requireObject } from '../fields';
import { HttpError } from '../http';

/** Where a listing is, in degrees: `latitude` from -90 to 90 and `longitude` from -180 to 180. */
export interface Location {
  latitude: number;
  longitude: number;
}

/**
 * A box on the map, in degrees: its southern and northern latitudes and its western and eastern longitudes. Its edges
 * are in the box: a listing placed on one is found.
 */
export interface Area {
  south: number;
  west: number;
  north: number;
  east: number;
}

const LATITUDE_LIMIT = 90;
const LONGITUDE_LIMIT = 180;
/** A number of degrees written in decimal notation, with an optional minus sign: `-12.5`, `38`, `0`. */
const DEGREES = /^-?\d+(\.\d+)?$/;
const AREA_EDGES = ['south', 'west', 'north', 'east'] as const;

function withinLimit(degrees: number, limit: number): boolean {
  return degrees >= -limit && degrees <= limit;
}

/**
 * The location a host places a listing at: `latitude` and `longitude` in the body, numbers in degrees. A missing or
 * mistyped field is `400`; a coordinate out of range is `422`.
 */
export function parseLocation(body: unknown): Location {
  const fields = requireObject(body);
  const latitude = requireNumber(fields, 'latitude');
  const longitude = requireNumber(fields, 'longitude');
  if (!withinLimit(latitude, LATITUDE_LIMIT)) {
    throw new HttpError(422, `latitude must be from -${LATITUDE_LIMIT} to ${LATITUDE_LIMIT} degrees`);
  }
  if (!withinLimit(longitude, LONGITUDE_LIMIT)) {
    throw new HttpError(422, `longitude must be from -${LONGITUDE_LIMIT} to ${LONGITUDE_LIMIT} degrees`);
  }
  return { latitude, longitude };
}

/** One edge of an area, read from the query string: a number of degrees within `limit`. Anything else is `400`. */
function areaEdge(query: Record<string, unknown>, name: (typeof AREA_EDGES)[number], limit: number): number {
  const value = queryValue(query, name)!;
  if (!DEGREES.test(value)) {
    throw new HttpError(400, `${name} must be a number of degrees`);
  }
  const degrees = Number(value);
  if (!withinLimit(degrees, limit)) {
    throw new HttpError(400, `${name} must be from -${limit} to ${limit} degrees`);
  }
  return degrees;
}

/**
 * The area a search asks for: `south`, `west`, `north` and `east` in the query, all four or none. Absent: `undefined`.
 * Given in part, outside the range of its edge, not a number of degrees, or with a south above its north or a west
 * east of its east, it is `400`.
 */
export function parseArea(query: Record<string, unknown>): Area | undefined {
  const given = AREA_EDGES.filter(name => queryValue(query, name) !== undefined);
  if (given.length === 0) {
    return undefined;
  }
  if (given.length !== AREA_EDGES.length) {
    throw new HttpError(400, 'south, west, north and east must be given together');
  }
  const south = areaEdge(query, 'south', LATITUDE_LIMIT);
  const north = areaEdge(query, 'north', LATITUDE_LIMIT);
  const west = areaEdge(query, 'west', LONGITUDE_LIMIT);
  const east = areaEdge(query, 'east', LONGITUDE_LIMIT);
  if (south > north) {
    throw new HttpError(400, 'south must not be above north');
  }
  if (west > east) {
    throw new HttpError(400, 'west must not be east of east');
  }
  return { south, west, north, east };
}
