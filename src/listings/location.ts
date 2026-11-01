import { isRecord, Problem } from './listing-description';

/** Where a listing is, in degrees: a latitude from -90 to 90 and a longitude from -180 to 180. */
export interface Location {
  readonly latitude: number;
  readonly longitude: number;
}

/**
 * Reads a location from a request body. A body or coordinate of the wrong JSON type is a 400; a coordinate out of its
 * range is a 422.
 */
export function describeLocation(body: unknown): Location | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { latitude, longitude } = body;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') {
    return { status: 400, error: 'latitude and longitude must be numbers, in degrees' };
  }
  if (!(latitude >= -90 && latitude <= 90)) {
    return { status: 422, error: 'the latitude must be from -90 to 90 degrees' };
  }
  if (!(longitude >= -180 && longitude <= 180)) {
    return { status: 422, error: 'the longitude must be from -180 to 180 degrees' };
  }
  return { latitude, longitude };
}
