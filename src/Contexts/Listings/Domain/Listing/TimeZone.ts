import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { CountryCode } from './Country';
import { InvalidTimeZone } from './ListingExceptions';

/**
 * The main time zone of each country a listing may be in: the one a listing reads its times in until its host sets its own. A country
 * with several zones has the one most of its homes are in; its host sets another where the home is elsewhere.
 */
export const COUNTRY_TIME_ZONES: Record<CountryCode, string> = {
  AT: 'Europe/Vienna',
  BE: 'Europe/Brussels',
  CH: 'Europe/Zurich',
  DE: 'Europe/Berlin',
  ES: 'Europe/Madrid',
  FR: 'Europe/Paris',
  GB: 'Europe/London',
  IE: 'Europe/Dublin',
  IT: 'Europe/Rome',
  JP: 'Asia/Tokyo',
  LU: 'Europe/Luxembourg',
  NL: 'Europe/Amsterdam',
  PT: 'Europe/Lisbon',
  US: 'America/New_York',
};

/** Who gave a listing its zone: its host side, or the place it was put at (a locator read the zone there). */
export type TimeZoneSource = 'host' | 'location';

/** Whether the runtime knows a zone of the tz database by this name, as written (`Europe/Paris`). */
function isKnownZone(name: string): boolean {
  if (!/^[A-Za-z]+(?:\/[A-Za-z0-9_+-]+)+$/.test(name) && name !== 'UTC') return false;
  try {
    return new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions().timeZone === name;
  } catch {
    return false;
  }
}

/**
 * The time zone a listing's times are read in (the arrival hour of its house rules): a zone of the tz database, by its name, as the
 * runtime knows it (`Europe/Paris`, `America/Los_Angeles`). Anything else is refused by name.
 */
export class TimeZone extends ValueObject<{ name: string }> {
  static create(raw: unknown): IResult<TimeZone> {
    if (typeof raw !== 'string' || !isKnownZone(raw)) return Result.fail(new InvalidTimeZone(raw));
    return Result.ok(new TimeZone({ name: raw }));
  }

  /** The main zone of a country: what a listing reads its times in until its host sets its own. */
  static ofCountry(country: CountryCode): TimeZone {
    return new TimeZone({ name: COUNTRY_TIME_ZONES[country] });
  }

  get name(): string {
    return this.value.name;
  }

  protected equalsValue(a: { name: string }, b: { name: string }): boolean {
    return a.name === b.name;
  }
}

/**
 * The moment a day's wall-clock time is in a zone: `day` (YYYY-MM-DD) at `time` (HH:MM) as read on a clock in `zone`, as an instant.
 * A time a change of the clocks skips is read an hour later; one it repeats, the second time (the later instant).
 */
export function instantIn(zone: string, day: string, time: string): Date {
  const asUtc = new Date(`${day}T${time}:00.000Z`);
  const offsetAt = (instant: Date): number => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
        .formatToParts(instant)
        .map(part => [part.type, part.value]),
    );
    const wall = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
    );
    return wall - instant.getTime();
  };
  const first = new Date(asUtc.getTime() - offsetAt(asUtc));
  const second = new Date(asUtc.getTime() - offsetAt(first));
  return offsetAt(first) === offsetAt(second) ? first : new Date(Math.max(first.getTime(), second.getTime()));
}
