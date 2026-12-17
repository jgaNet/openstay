import { HttpOutsideCalendars, OUTSIDE_CALENDAR_MAX_BYTES } from './HttpOutsideCalendars';

/**
 * The outside calendars over HTTP (feature 96), through the guarded fetch (ADR 157): an address a host gives is read when it is a
 * public https address, and every other answer is null, the calendar's `unreachable` — a private address, a redirect to one, an http
 * link kept from before, a body past 2 MB.
 */
const CALENDAR = 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n';

function calendars(answers: Record<string, () => Response>) {
  const asked: string[] = [];
  const redirects: (string | undefined)[] = [];
  const outside = new HttpOutsideCalendars({
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      asked.push(String(input));
      redirects.push(init?.redirect);
      const answer = answers[String(input)];
      if (!answer) throw new TypeError('fetch failed');
      return answer();
    }) as typeof fetch,
    resolve: async hostname =>
      ({ 'cal.example': ['93.184.216.34'], 'inside.example': ['10.0.0.3'], 'meta.example': ['169.254.169.254'] })[
        hostname
      ] ?? [],
  });
  return { asked, redirects, outside };
}

describe('HttpOutsideCalendars', () => {
  it('reads the body of a public https address, after a redirect checked again', async () => {
    const { asked, redirects, outside } = calendars({
      'https://cal.example/moved.ics': () =>
        new Response('', { status: 301, headers: { location: 'https://cal.example/a.ics' } }),
      'https://cal.example/a.ics': () => new Response(CALENDAR, { status: 200 }),
    });
    expect(await outside.nightsHeldAt('https://cal.example/moved.ics')).toBe(CALENDAR);
    expect(asked).toEqual(['https://cal.example/moved.ics', 'https://cal.example/a.ics']);
    expect(redirects).toEqual(['manual', 'manual']);
  });

  it('refuses a private address, by its name or as an IP literal, and an http link kept from before, without asking it', async () => {
    const { asked, outside } = calendars({});
    for (const url of [
      'https://inside.example/a.ics',
      'https://meta.example/latest/meta-data',
      'https://127.0.0.1:5432/a.ics',
      'https://[fd00::1]/a.ics',
      'http://cal.example/a.ics',
    ]) {
      expect([url, await outside.nightsHeldAt(url)]).toEqual([url, null]);
    }
    expect(asked).toEqual([]);
  });

  it('refuses a redirect to a private address without following it', async () => {
    const { asked, outside } = calendars({
      'https://cal.example/a.ics': () =>
        new Response('', { status: 302, headers: { location: 'https://inside.example/admin' } }),
    });
    expect(await outside.nightsHeldAt('https://cal.example/a.ics')).toBeNull();
    expect(asked).toEqual(['https://cal.example/a.ics']);
  });

  it('cuts a body past 2 MB while it streams, and never reads it to the end', async () => {
    let served = 0;
    const { outside } = calendars({
      'https://cal.example/endless.ics': () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              served += 65_536;
              controller.enqueue(new Uint8Array(65_536).fill(0x41));
              if (served >= 64 * 1024 * 1024) controller.close();
            },
          }),
          { status: 200 },
        ),
    });
    expect(await outside.nightsHeldAt('https://cal.example/endless.ics')).toBeNull();
    expect(served).toBeLessThan(OUTSIDE_CALENDAR_MAX_BYTES + 4 * 65_536);
  });

  it('answers null for an error status and a network error', async () => {
    const { outside } = calendars({ 'https://cal.example/down.ics': () => new Response('down', { status: 503 }) });
    expect(await outside.nightsHeldAt('https://cal.example/down.ics')).toBeNull();
    expect(await outside.nightsHeldAt('https://cal.example/none.ics')).toBeNull();
  });
});
