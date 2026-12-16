import { GuardedFetch, GuardedFetchOptions } from '@Architecture/Infrastructure/Http/GuardedFetch';

import { IOutsideCalendars } from '@Contexts/Booking/Application/Ports/IOutsideCalendars';

/** How long an outside calendar has to answer, in milliseconds (feature 96). */
export const OUTSIDE_CALENDAR_TIMEOUT_MS = 10_000;

/** The most bytes an outside calendar is read to: 2 MB, years of a busy listing's events; a body past it is stopped there. */
export const OUTSIDE_CALENDAR_MAX_BYTES = 2_097_152;

/**
 * The outside calendars over HTTP (feature 96), through the building blocks' guarded fetch (ADR 157): a `GET` of the address, whose
 * body is the answer when it is a 2xx given within 10 seconds and 2 MB. The address is a person's, so it is held to the guards of
 * any address a person gives: https only, a public host checked before connecting and at the connection, each redirect checked
 * again. Anything else — an address it does not fetch (an `http://` link kept from before ADR 157 among them), an error status, no
 * answer in time, a body past the limit — is null, which the calendar reads as `unreachable`.
 */
export class HttpOutsideCalendars implements IOutsideCalendars {
  readonly #guarded: GuardedFetch;

  constructor(options: GuardedFetchOptions = {}) {
    this.#guarded = new GuardedFetch({
      timeoutMs: OUTSIDE_CALENDAR_TIMEOUT_MS,
      maxBytes: OUTSIDE_CALENDAR_MAX_BYTES,
      ...options,
    });
  }

  async nightsHeldAt(url: string): Promise<string | null> {
    const answered = await this.#guarded.get(url, { accept: 'text/calendar' });
    if ('refused' in answered) return null;
    return new TextDecoder().decode(answered.bytes);
  }
}
