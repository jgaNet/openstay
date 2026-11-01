import { Refusal } from '../errors';

/** Where a listing is, in degrees: a latitude from -90 to 90 and a longitude from -180 to 180. */
export interface Location {
  latitude: number;
  longitude: number;
}

/** The ranges a degree may be in, and the name a refusal gives it. */
export const LATITUDE = { name: 'the latitude', limit: 90 } as const;
export const LONGITUDE = { name: 'the longitude', limit: 180 } as const;

/** Whether a number is a finite degree from `-limit` to `limit`, both included. */
export function inDegrees(value: number, limit: number): boolean {
  return Number.isFinite(value) && value >= -limit && value <= limit;
}

/**
 * Checks the location a host places a listing at. Both coordinates must be numbers in range; anything else is refused
 * with a 422. Returns the location as it is given.
 */
export function checkLocation(input: unknown): Location {
  const { latitude, longitude } = (input ?? {}) as Partial<Record<keyof Location, unknown>>;
  if (typeof latitude !== 'number' || !inDegrees(latitude, LATITUDE.limit)) {
    throw new Refusal(422, `${LATITUDE.name} is a number of degrees, from -90 to 90`);
  }
  if (typeof longitude !== 'number' || !inDegrees(longitude, LONGITUDE.limit)) {
    throw new Refusal(422, `${LONGITUDE.name} is a number of degrees, from -180 to 180`);
  }
  return { latitude, longitude };
}
