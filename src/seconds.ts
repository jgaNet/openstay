/**
 * A whole number of seconds read from an environment variable. Unset or empty is `fallback`. Anything else that
 * is not a whole number of seconds, 1 or more, stops the application from starting.
 */
export function secondsFromEnvironment(name: string, value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') {
    return fallback;
  }
  if (!/^\d+$/.test(value) || Number(value) < 1) {
    throw new Error(`${name} must be a whole number of seconds, 1 or more`);
  }
  return Number(value);
}
