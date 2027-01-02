import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A traveller's own agenda over HTTP (ADR 193): things to do found without a trip (here from a fake DATAtourisme), kept, changed and
 * removed in the caller's calendar, attached to a trip as a visit with the same id and detached back, given back when the trip is
 * deleted, and read in a calendar application by a secret link.
 */
let app: FastifyApplication;
let api: string;
let datatourisme: Server;
/** The circles DATAtourisme was last asked about, by what was searched. */
const circles: string[] = [];

const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const after = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

const located = { geo: { latitude: 46.16, longitude: -1.15 }, address: [{ addressLocality: 'La Rochelle' }] };

beforeAll(async () => {
  datatourisme = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    const url = new URL(req.url ?? '/', 'http://datatourisme');
    const circle = url.searchParams.get('geo_distance');
    if (circle) circles.push(circle.split(',')[2]);
    if (url.pathname.endsWith('/w/api.php')) return void res.end(JSON.stringify({ query: { pages: [] } }));
    if (url.pathname.endsWith('/placeOfInterest')) {
      const food = (url.searchParams.get('filters') ?? '').includes('Restaurant');
      return void res.end(
        JSON.stringify({
          objects: food
            ? []
            : [
                {
                  uuid: 'aquarium',
                  label: { fr: ['Aquarium'] },
                  type: ['PlaceOfInterest', 'https://www.datatourisme.fr/ontology/core#Museum'],
                  isLocatedAt: [located],
                },
              ],
        }),
      );
    }
    res.end(
      JSON.stringify({
        objects: [
          {
            uuid: 'concert',
            label: { fr: ['Concert sur le port'] },
            type: ['schema:Event', 'https://www.datatourisme.fr/ontology/core#Concert'],
            takesPlaceAt: [{ startDate: after(2), endDate: after(2), startTime: '20:30:00' }],
            isLocatedAt: [located],
            hasContact: [{ homepage: ['https://port.example/concert'] }],
          },
        ],
        meta: { total: 1 },
      }),
    );
  });
  await new Promise<void>(resolve => datatourisme.listen(0, '127.0.0.1', resolve));
  const port = (datatourisme.address() as AddressInfo).port;
  app = await createApplication({
    dataTourismeApiKey: 'dt-key',
    dataTourismeUrl: `http://127.0.0.1:${port}/v1`,
    wikipediaApiUrl: `http://127.0.0.1:${port}/{lang}/w/api.php`,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  await new Promise(resolve => datatourisme.close(resolve));
});

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string }; error?: string };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

type Item = { id: string; origin: string; title: string; tripId: string | null; overlaps: string[]; booked: boolean };
const agendaOf = async (token: string, query = '') =>
  (await (await request('GET', `/agenda${query}`, undefined, token)).json()) as {
    today: string;
    items: Item[];
    trips: { id: string }[];
    entries: number;
  };

describe('Trips: a personal agenda (ADR 193)', () => {
  it('finds things to do without a trip, keeps one, and does not propose it again', async () => {
    const token = await account(`agenda-search-${Date.now()}@example.com`);
    const search = `/activities?lat=46.16&lng=-1.15&place=La%20Rochelle&from=${after(2)}&to=${after(2)}`;
    const anonymous = await request('GET', search);
    expect(anonymous.status).toBe(401);
    const bad = await request(
      'GET',
      `/activities?lat=46.16&lng=-1.15&from=${after(2)}&to=${after(40)}`,
      undefined,
      token,
    );
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: 'InvalidActivitySearch' });

    const found = await request('GET', search, undefined, token);
    expect(found.status).toBe(200);
    const activities = (await found.json()) as {
      place: { name: string };
      days: string[];
      events: { id: string; title: string; day: string; time: string; url: string }[];
      sights: { id: string; day: string }[];
    };
    expect(activities.place.name).toBe('La Rochelle');
    expect(activities.days).toEqual([after(2)]);
    expect(activities.events.map(e => [e.id, e.day, e.time])).toEqual([['concert', after(2), '20:30']]);
    expect(activities.sights.map(s => s.id)).toEqual(['aquarium']);

    // No trip: keeping it opens the agenda, never a trip.
    const event = activities.events[0];
    const kept = await command(
      'POST',
      '/agenda/entries',
      {
        title: event.title,
        kind: 'culture',
        day: event.day,
        time: event.time,
        url: event.url,
        source: { provider: 'DATAtourisme', externalId: event.id },
        ownerId: 'someone-else',
      },
      token,
    );
    expect(kept.status).toBe('SUCCESS');
    expect(((await (await request('GET', '/trips/mine', undefined, token)).json()) as unknown[]).length).toBe(0);

    const again = await command(
      'POST',
      '/agenda/entries',
      { title: 'Le concert', day: event.day, source: { provider: 'DATAtourisme', externalId: event.id } },
      token,
    );
    expect(again).toMatchObject({ status: 'ERROR', error: 'DuplicateAgendaEntry' });

    const next = (await (await request('GET', search, undefined, token)).json()) as { events: unknown[] };
    expect(next.events).toEqual([]);
  });

  it('proposes no thing to do the caller passed, and still proposes it to anyone else (the storm fresh-proposals)', async () => {
    const ana = await account(`agenda-pass-ana-${Date.now()}@example.com`);
    const bob = await account(`agenda-pass-bob-${Date.now()}@example.com`);
    const search = `/activities?lat=46.16&lng=-1.15&from=${after(2)}&to=${after(2)}`;
    const found = async (token: string, again = '') => {
      const answered = (await (await request('GET', search + again, undefined, token)).json()) as {
        events: { id: string; weather: unknown; wet: boolean; underway: boolean }[];
        sights: { id: string }[];
      };
      return answered;
    };
    const first = await found(ana);
    expect(first.events[0]).toMatchObject({ id: 'concert', weather: null, wet: false, underway: false });

    expect((await request('POST', '/agenda/activities/concert/pass')).status).toBe(401);
    // No agenda yet: passing opens it, never a trip.
    expect(await command('POST', '/agenda/activities/concert/pass', undefined, ana)).toMatchObject({
      status: 'SUCCESS',
      result: { id: 'concert' },
    });
    await command('POST', '/agenda/activities/aquarium/pass', undefined, ana);
    expect(await command('POST', '/agenda/activities/concert/pass', undefined, ana)).toMatchObject({
      status: 'SUCCESS',
    });
    expect(((await (await request('GET', '/trips/mine', undefined, ana)).json()) as unknown[]).length).toBe(0);

    const later = await found(ana);
    expect([later.events.map(e => e.id), later.sights.map(s => s.id)]).toEqual([[], []]);
    const other = await found(bob);
    expect([other.events.map(e => e.id), other.sights.map(s => s.id)]).toEqual([['concert'], ['aquarium']]);
    // Asked back, what was passed is proposed again, the outing and the place alike (the owner, 1 January 2027).
    const back = await found(ana, '&again=true');
    expect([back.events.map(e => e.id), back.sights.map(s => s.id)]).toEqual([['concert'], ['aquarium']]);
    // Asked farther, every circle is three times as wide: places to visit, to eat, and events (the owner, 1 January 2027).
    circles.length = 0;
    await found(ana, '&wider=true');
    expect([...circles].sort()).toEqual(['30km', '45km', '9km']);

    const invalid = await command('POST', '/agenda/activities/a%20b/pass', undefined, ana);
    expect(invalid).toMatchObject({ status: 'ERROR', error: 'InvalidProposal' });
  });

  it('shows, changes and removes the caller’s own entries, never another’s', async () => {
    const ana = await account(`agenda-ana-${Date.now()}@example.com`);
    const bob = await account(`agenda-bob-${Date.now()}@example.com`);
    expect((await request('GET', '/agenda')).status).toBe(401);
    expect(await agendaOf(ana)).toMatchObject({ today, items: [], entries: 0 });

    const concert = (
      await command('POST', '/agenda/entries', { title: 'Concert', day: after(3), time: '20:00', duration: 120 }, ana)
    ).result!.id;
    const dinner = (
      await command(
        'POST',
        '/agenda/entries',
        { title: 'Dîner', day: after(3), time: '21:00', reservation: 'booked' },
        ana,
      )
    ).result!.id;
    const shown = await agendaOf(ana);
    expect(shown.items.map(i => [i.id, i.origin, i.overlaps, i.booked])).toEqual([
      [concert, 'entry', [dinner], false],
      [dinner, 'entry', [concert], true],
    ]);
    expect((await agendaOf(ana, `?from=${after(4)}`)).items).toEqual([]);

    expect(await command('PATCH', `/agenda/entries/${concert}`, { time: '18:00' }, bob)).toMatchObject({
      status: 'ERROR',
    });
    expect(await command('DELETE', `/agenda/entries/${concert}`, undefined, bob)).toMatchObject({ status: 'ERROR' });
    expect((await command('PATCH', `/agenda/entries/${concert}`, { time: '18:00', duration: 60 }, ana)).status).toBe(
      'SUCCESS',
    );
    expect((await agendaOf(ana)).items.every(i => i.overlaps.length === 0)).toBe(true);
    expect((await command('DELETE', `/agenda/entries/${dinner}`, undefined, ana)).status).toBe('SUCCESS');
    expect((await agendaOf(ana)).items.map(i => i.id)).toEqual([concert]);
  });

  it('attaches an entry to a trip with the same id, detaches it back, and gives it back when the trip is deleted', async () => {
    const ana = await account(`agenda-trip-${Date.now()}@example.com`);
    const bob = await account(`agenda-member-${Date.now()}@example.com`);
    const tripId = (
      await command(
        'POST',
        '/trips',
        { name: 'Rochelle', stages: [{ place: { name: 'La Rochelle' }, checkIn: after(1), checkOut: after(4) }] },
        ana,
      )
    ).result!.id;
    const invitation = (
      (await (await request('GET', `/trips/${tripId}`, undefined, ana)).json()) as { invitation: string }
    ).invitation;
    expect((await request('POST', `/trip-invitations/${invitation}/join`, undefined, bob)).status).toBe(200);

    const entry = (await command('POST', '/agenda/entries', { title: 'Aquarium', day: after(2) }, ana)).result!.id;
    const outside = (await command('POST', '/agenda/entries', { title: 'Plus tard', day: after(20) }, ana)).result!.id;
    const calendar = await agendaOf(ana);
    expect(calendar.trips.map(t => t.id)).toEqual([tripId]);
    expect(calendar.items.map(i => i.origin)).toEqual(['stage', 'entry', 'entry']);

    expect(await command('POST', `/agenda/entries/${outside}/attach`, { tripId }, ana)).toMatchObject({
      status: 'ERROR',
      error: 'VisitOutsideTrip',
    });
    expect((await command('POST', `/agenda/entries/${entry}/attach`, { tripId }, ana)).status).toBe('SUCCESS');
    const trip = (await (await request('GET', `/trips/${tripId}`, undefined, bob)).json()) as {
      visits: { id: string }[];
    };
    expect(trip.visits.map(v => v.id)).toEqual([entry]);
    const attached = await agendaOf(ana);
    expect(attached.entries).toBe(1);
    expect(attached.items.find(i => i.id === entry)).toMatchObject({ origin: 'visit', tripId });
    expect((await agendaOf(bob)).items.find(i => i.id === entry)).toMatchObject({ origin: 'visit' });

    // Bob detaches it: it is his now, with the same id.
    expect((await command('POST', `/trips/${tripId}/visits/${entry}/detach`, undefined, bob)).status).toBe('SUCCESS');
    expect((await agendaOf(bob)).items.find(i => i.id === entry)).toMatchObject({ origin: 'entry' });
    expect((await agendaOf(ana)).items.some(i => i.id === entry)).toBe(false);

    // Bob attaches it again, and Ana deletes the trip: it goes back to Bob, who attached it.
    expect((await command('POST', `/agenda/entries/${entry}/attach`, { tripId }, bob)).status).toBe('SUCCESS');
    expect((await command('DELETE', `/trips/${tripId}`, undefined, ana)).status).toBe('SUCCESS');
    for (let attempt = 0; attempt < 200; attempt++) {
      if ((await agendaOf(bob)).items.some(i => i.id === entry && i.origin === 'entry')) break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect((await agendaOf(bob)).items.map(i => [i.id, i.origin])).toEqual([[entry, 'entry']]);
    expect((await agendaOf(ana)).items.map(i => i.id)).toEqual([outside]);
  });

  it('reads the whole agenda in a calendar application by one secret link — its entries and every trip of the person — renewed by its owner', async () => {
    const token = await account(`agenda-ics-${Date.now()}@example.com`);
    expect(await (await request('GET', '/agenda/calendar-link', undefined, token)).json()).toEqual({ url: null });
    await command('POST', '/agenda/entries', { title: 'Concert', day: after(2), time: '20:30' }, token);
    // Two trips of the person, each with its stage and a visit: the one link gathers them all beside the entries.
    for (const [name, place, visit, from] of [
      ['Atlantique', 'La Rochelle', 'Aquarium', 5],
      ['Alpes', 'Annecy', 'Tour du lac', 30],
    ] as const) {
      const tripId = (
        await command(
          'POST',
          '/trips',
          { name, stages: [{ place: { name: place }, checkIn: after(from), checkOut: after(from + 2) }] },
          token,
        )
      ).result!.id;
      await command(
        'POST',
        `/trips/${tripId}/visits`,
        { visits: [{ title: visit, kind: 'culture', day: after(from) }] },
        token,
      );
    }
    const { url } = (await (await request('GET', '/agenda/calendar-link', undefined, token)).json()) as { url: string };
    // The address is whole (ADR 227): a calendar application opens it as it is.
    expect(url.startsWith(`${app.address}/${app.apiPrefix}/agenda-calendars/`)).toBe(true);
    const ics = await fetch(url);
    expect(ics.headers.get('content-type')).toContain('text/calendar');
    const body = await ics.text();
    for (const summary of ['Concert', 'La Rochelle', 'Aquarium', 'Annecy', 'Tour du lac'])
      expect(body).toContain(`SUMMARY:${summary}`);

    const renewed = await request('POST', '/agenda/calendar-link/renew', undefined, token);
    const next = ((await renewed.json()) as { url: string }).url;
    expect(next).not.toBe(url);
    expect((await fetch(url)).status).toBe(404);
    expect((await fetch(next)).status).toBe(200);
  });

  it('answers the places a walk tells around the walker, the nearest first, while the walk mode is not reserved (ADR 245)', async () => {
    const token = await account(`walk-${Date.now()}@example.com`);
    expect((await request('GET', '/walks/places?lat=46.16&lng=-1.15')).status).toBe(401);
    const bad = await request('GET', '/walks/places?lat=146&lng=-1.15', undefined, token);
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: 'InvalidWalkPoint' });
    const found = await request('GET', '/walks/places?lat=46.1601&lng=-1.1502&lang=fr', undefined, token);
    expect(found.status).toBe(200);
    const walk = (await found.json()) as {
      places: { id: string; title: string; kind: string; place: { lat: number; lng: number } }[];
      source: { name: string };
    };
    expect(walk.places.map(p => [p.id, p.title, p.kind])).toEqual([['aquarium', 'Aquarium', 'culture']]);
    expect(walk.places[0].place).toMatchObject({ lat: 46.16, lng: -1.15 });
    expect(walk.source.name).toBe('DATAtourisme');
  });
});
