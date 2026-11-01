import { HttpError } from './http';

/** The request body, which must be a JSON object. Anything else is `400`. */
export function requireObject(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'the body must be a JSON object');
  }
  return body as Record<string, unknown>;
}

/** A field that must be present and a string. Missing or mistyped is `400`. */
export function requireString(fields: Record<string, unknown>, field: string): string {
  const value = fields[field];
  if (value === undefined) {
    throw new HttpError(400, `${field} is required`);
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, `${field} must be a string`);
  }
  return value;
}

/** A field that must be present and a number. Missing or mistyped is `400`. */
export function requireNumber(fields: Record<string, unknown>, field: string): number {
  const value = fields[field];
  if (value === undefined) {
    throw new HttpError(400, `${field} is required`);
  }
  if (typeof value !== 'number') {
    throw new HttpError(400, `${field} must be a number`);
  }
  return value;
}
