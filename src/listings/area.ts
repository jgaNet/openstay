import type { Problem } from './listing-description';

/** A box on the map: its southern and northern latitudes and its western and eastern longitudes, in degrees. */
export interface Area {
  readonly south: number;
  readonly west: number;
  readonly north: number;
  readonly east: number;
}

export const AREA_EDGES = ['south', 'west', 'north', 'east'] as const;

/** A decimal number written with digits, an optional sign and an optional fraction: no spaces, no exponent. */
const NUMBER_PATTERN = /^[+-]?(\d+\.?\d*|\.\d+)$/;

/**
 * Reads an area from a search's query string. None of the four edges is no area, and that is `undefined`. All four
 * edges, each a number in degrees, make one; the south is not above the north and the west is not east of the east.
 * Some edges without the others, a value that is not a number, a latitude out of -90 to 90 or a longitude out of
 * -180 to 180 are a 400.
 */
export function describeArea(query: Record<string, unknown>): Area | undefined | Problem {
  const bad = (error: string): Problem => ({ status: 400, error });
  const given = AREA_EDGES.filter(edge => query[edge] !== undefined);
  if (given.length === 0) {
    return undefined;
  }
  if (given.length !== AREA_EDGES.length) {
    return bad('an area needs all of south, west, north and east, or none of them');
  }
  const numbers: number[] = [];
  for (const edge of AREA_EDGES) {
    const text = query[edge];
    if (typeof text !== 'string' || !NUMBER_PATTERN.test(text)) {
      return bad('south, west, north and east must each be given once, as a number of degrees');
    }
    numbers.push(Number(text));
  }
  const [south, west, north, east] = numbers;
  if (south < -90 || south > 90 || north < -90 || north > 90) {
    return bad('the south and north must be latitudes from -90 to 90 degrees');
  }
  if (west < -180 || west > 180 || east < -180 || east > 180) {
    return bad('the west and east must be longitudes from -180 to 180 degrees');
  }
  if (south > north) {
    return bad('the south must not be above the north');
  }
  if (west > east) {
    return bad('the west must not be east of the east');
  }
  return { south, west, north, east };
}
