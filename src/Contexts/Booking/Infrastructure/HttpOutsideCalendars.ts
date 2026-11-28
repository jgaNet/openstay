import { IOutsideCalendars } from '@Contexts/Booking/Application/Ports/IOutsideCalendars';

/** How long an outside calendar has to answer, in milliseconds (feature 96). */
export const OUTSIDE_CALENDAR_TIMEOUT_MS = 10_000;

/**
 * The outside calendars over HTTP: a `GET` of the address, whose body is the answer when it is a 2xx given whole within
 * 10 seconds; anything else — an error status, no answer in time, a connection refused — is null (feature 96).
 */
export class HttpOutsideCalendars implements IOutsideCalendars {
  constructor(private readonly timeoutMs: number = OUTSIDE_CALENDAR_TIMEOUT_MS) {}

  async nightsHeldAt(url: string): Promise<string | null> {
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { accept: 'text/calendar' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (response.status < 200 || response.status > 299) {
        await response.body?.cancel();
        return null;
      }
      return await response.text();
    } catch {
      return null;
    }
  }
}
