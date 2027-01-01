import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Events proposed for a stage over HTTP (ADR 189): those DATAtourisme knows around its place on the days of the stay, here from a fake
 * DATAtourisme; an event kept as a visit is not proposed again, and a stage with no point is StageNotLocated.
 */
let app: FastifyApplication;
let api: string;
let datatourisme: Server;
const asked: { query: URLSearchParams; key: string | undefined }[] = [];

const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const after = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

const poi = (uuid: string, label: string, type: string, start: string, end: string, more: object = {}) => ({
  uuid,
  label: { fr: [label] },
  type: ['schema:Event', `https://www.datatourisme.fr/ontology/core#${type}`],
  takesPlaceAt: [{ startDate: start, endDate: end }],
  isLocatedAt: [{ geo: { latitude: 47.22, longitude: -1.55 }, address: [{ addressLocality: 'Nantes' }] }],
  ...more,
});

const place = (uuid: string, label: string, type: string, lat: number, lng: number, more: object = {}) => ({
  uuid,
  label: { fr: [label] },
  type: ['PlaceOfInterest', `https://www.datatourisme.fr/ontology/core#${type}`],
  isLocatedAt: [{ geo: { latitude: lat, longitude: lng }, address: [{ addressLocality: 'Nantes' }] }],
  ...more,
});
const weekdayOf = (day: string) =>
  ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][
    new Date(`${day}T00:00:00Z`).getUTCDay()
  ];
// The museum is open on the stay's second day only; the closed place on none of its days; the park's hours are not known.
const MUSEUM = place('museum', "Musée d'arts", 'Museum', 47.219, -1.547, {
  isLocatedAt: [
    {
      geo: { latitude: 47.219, longitude: -1.547 },
      address: [{ addressLocality: 'Nantes' }],
      openingHoursSpecification: [{ dayOfWeek: [weekdayOf(after(1))], opens: '11:00:00', closes: '19:00:00' }],
    },
  ],
});
const CLOSED = place('closed', 'Fermé', 'CulturalSite', 47.218, -1.553, {
  isLocatedAt: [
    {
      geo: { latitude: 47.218, longitude: -1.553 },
      openingHoursSpecification: [{ validFrom: after(40), validThrough: after(50) }],
    },
  ],
});
const PARK = place('park', 'Jardin des plantes', 'ParkAndGarden', 47.22, -1.543);
const BISTRO = place('bistro', 'LE BISTROT', 'Restaurant', 47.2185, -1.5545);

beforeAll(async () => {
  datatourisme = createServer((req, res) => {
    if (!/^\/(fr|en)\/w\//.test(req.url ?? ''))
      asked.push({
        query: new URL(req.url ?? '/', 'http://datatourisme').searchParams,
        key: req.headers['x-api-key'] as string | undefined,
      });
    res.setHeader('content-type', 'application/json');
    const url = new URL(req.url ?? '/', 'http://datatourisme');
    // The encyclopedia (ADR 190): an article near the park names it; its image and its credit.
    if (url.pathname.endsWith('/w/api.php')) {
      if (url.searchParams.get('generator') === 'geosearch')
        return void res.end(
          JSON.stringify({
            query: {
              pages: url.searchParams.get('ggscoord')!.startsWith('47.22|-1.543')
                ? [
                    {
                      title: 'Nantes',
                      thumbnail: { source: 'https://upload.wikimedia.org/nantes.jpg' },
                      pageimage: 'Nantes.jpg',
                    },
                    {
                      title: 'Jardin des Plantes',
                      thumbnail: { source: 'https://thumb.wikimedia.org/jardin.jpg' },
                      pageimage: 'Jardin_des_plantes.jpg',
                    },
                  ]
                : [],
            },
          }),
        );
      return void res.end(
        JSON.stringify({
          query: {
            pages: [
              {
                title: 'Fichier:Jardin des plantes.jpg',
                imageinfo: [
                  {
                    descriptionurl: 'https://commons.wikimedia.org/wiki/File:Jardin_des_plantes.jpg',
                    extmetadata: { Artist: { value: '<a>Jules</a>' }, LicenseShortName: { value: 'CC BY 4.0' } },
                  },
                ],
              },
            ],
          },
        }),
      );
    }
    if (url.pathname.endsWith('/placeOfInterest')) {
      const food = (url.searchParams.get('filters') ?? '').includes('Restaurant');
      return void res.end(JSON.stringify({ objects: food ? [BISTRO] : [MUSEUM, CLOSED, PARK] }));
    }
    res.end(
      JSON.stringify({
        objects: [
          poi('concert', 'Concert au château', 'Concert', after(1), after(1), {
            takesPlaceAt: [{ startDate: after(1), endDate: after(1), startTime: '20:30:00' }],
            hasContact: [{ homepage: ['https://chateau.example/concert'] }],
            hasDescription: [{ shortDescription: { fr: ['Un quatuor.'] } }],
          }),
          poi('market', 'Marché de nuit', 'Market', after(-3), after(10)),
          poi('later', 'Fête de l’automne', 'Festival', after(30), after(31)),
        ],
        meta: { total: 3 },
      }),
    );
  });
  await new Promise<void>(resolve => datatourisme.listen(0, '127.0.0.1', resolve));
  app = await createApplication({
    dataTourismeApiKey: 'dt-key',
    dataTourismeUrl: `http://127.0.0.1:${(datatourisme.address() as AddressInfo).port}/v1`,
    wikipediaApiUrl: `http://127.0.0.1:${(datatourisme.address() as AddressInfo).port}/{lang}/w/api.php`,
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

async function settled(
  operationId: string,
  token?: string,
): Promise<{ status: string; result?: { id: string }; error?: string }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; result?: { id: string }; error?: string };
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

type Proposals = {
  stage: { place: string };
  from: string;
  to: string;
  events: {
    id: string;
    title: string;
    kind: string;
    day: string;
    time: string | null;
    url: string | null;
    distanceKm: number;
  }[];
  source: { name: string; licence: string };
};

describe('Trips: events proposed for a stage', () => {
  it('proposes the events around the stage on its days, and not again once one is kept as a visit', async () => {
    const token = await account(`events-${Date.now()}@example.com`);
    const stranger = await account(`events-stranger-${Date.now()}@example.com`);
    const created = await command(
      'POST',
      '/trips',
      {
        name: 'Loire',
        from: today,
        to: after(6),
        stages: [
          { place: { name: 'Nantes', lat: 47.218, lng: -1.554 }, checkIn: today, checkOut: after(3) },
          { place: { name: 'Somewhere' }, checkIn: after(3), checkOut: after(6) },
        ],
      },
      token,
    );
    expect(created.status).toBe('SUCCESS');
    const tripId = created.result!.id;
    const stages = (
      (await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as { stages: { id: string }[] }
    ).stages;
    const path = `/trips/${tripId}/stages/${stages[0].id}/events`;

    expect((await request('GET', path)).status).toBe(401);
    expect((await request('GET', path, undefined, stranger)).status).toBe(403);
    expect((await request('GET', `/trips/${tripId}/stages/nowhere/events`, undefined, token)).status).toBe(404);
    const unlocated = await request('GET', `/trips/${tripId}/stages/${stages[1].id}/events`, undefined, token);
    expect(unlocated.status).toBe(400);
    expect(await unlocated.json()).toMatchObject({ error: 'StageNotLocated' });

    const answered = await request('GET', `${path}?lang=en`, undefined, token);
    expect(answered.status).toBe(200);
    const proposals = (await answered.json()) as Proposals;
    expect(proposals).toMatchObject({
      stage: { place: 'Nantes' },
      from: today,
      to: after(3),
      source: { name: 'DATAtourisme', licence: 'Licence Ouverte 2.0' },
    });
    expect(proposals.events.map(e => [e.id, e.kind, e.day, e.time])).toEqual([
      ['market', 'shopping', today, null],
      ['concert', 'culture', after(1), '20:30'],
    ]);
    expect(proposals.events[1].distanceKm).toBeLessThan(15);
    expect(asked.at(-1)!.key).toBe('dt-key');
    expect(asked.at(-1)!.query.get('lang')).toBe('en');
    expect(asked.at(-1)!.query.get('geo_distance')).toBe('47.21800,-1.55400,15km');

    // Kept: the concert becomes a visit, and is no longer proposed.
    const concert = proposals.events[1];
    const kept = await command(
      'POST',
      `/trips/${tripId}/visits`,
      {
        visits: [{ title: concert.title, kind: concert.kind, day: concert.day, time: concert.time, url: concert.url }],
      },
      token,
    );
    expect(kept.status).toBe('SUCCESS');
    const again = (await (await request('GET', path, undefined, token)).json()) as Proposals;
    expect(again.events.map(e => e.id)).toEqual(['market']);
  });

  it('proposes the places to visit around the stage on the days they are open, the nearest first', async () => {
    const token = await account(`sights-${Date.now()}@example.com`);
    const created = await command(
      'POST',
      '/trips',
      {
        name: 'Nantes',
        from: today,
        to: after(2),
        stages: [{ place: { name: 'Nantes', lat: 47.218, lng: -1.554 }, checkIn: today, checkOut: after(2) }],
      },
      token,
    );
    const tripId = created.result!.id;
    const stageId = (
      (await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as { stages: { id: string }[] }
    ).stages[0].id;
    await command('POST', `/trips/${tripId}/visits`, { visits: [{ title: 'Déjà prévu', day: today }] }, token);

    const answered = await request('GET', `/trips/${tripId}/stages/${stageId}/sights`, undefined, token);
    expect(answered.status).toBe(200);
    const sights = (await answered.json()) as {
      days: string[];
      sights: {
        id: string;
        title: string;
        kind: string;
        day: string;
        hoursKnown: boolean;
        imageUrl: string | null;
        imageCredit: { author: string | null; licence: string | null; page: string } | null;
        openDays: { day: string; opens: string | null }[];
      }[];
    };
    expect(sights.days).toEqual([today, after(1), after(2)]);
    expect(sights.sights.map(s => [s.id, s.kind, s.day, s.hoursKnown])).toEqual([
      ['bistro', 'meal', after(1), false],
      ['museum', 'culture', after(1), true],
      ['park', 'nature', after(1), false],
    ]);
    // A name in capitals is written as a person writes it; the park, which DATAtourisme shows no picture of, has the encyclopedia's.
    expect(sights.sights[0].title).toBe('Le Bistrot');
    expect(sights.sights.map(s => s.imageUrl)).toEqual([null, null, 'https://thumb.wikimedia.org/jardin.jpg']);
    expect(sights.sights[2].imageCredit).toEqual({
      author: 'Jules',
      licence: 'CC BY 4.0',
      page: 'https://commons.wikimedia.org/wiki/File:Jardin_des_plantes.jpg',
    });
    expect(sights.sights[1].openDays).toEqual([{ day: after(1), opens: '11:00', closes: '19:00' }]);
    expect(sights.sights[2].openDays.map(d => d.day)).toEqual([today, after(1), after(2)]);

    // Kept on a day of the stay, the museum is not proposed again.
    await command(
      'POST',
      `/trips/${tripId}/visits`,
      { visits: [{ title: "Musée d'arts", kind: 'culture', day: after(1) }] },
      token,
    );
    const again = (await (
      await request('GET', `/trips/${tripId}/stages/${stageId}/sights`, undefined, token)
    ).json()) as { sights: { id: string }[] };
    expect(again.sights.map(s => s.id)).toEqual(['bistro', 'park']);
  });

  it('proposes no event kept on any day of the trip, nor one a member passed, to that member only (the storm fresh-proposals)', async () => {
    const token = await account(`passes-${Date.now()}@example.com`);
    const friend = await account(`passes-friend-${Date.now()}@example.com`);
    const created = await command(
      'POST',
      '/trips',
      {
        name: 'Loire',
        from: today,
        to: after(6),
        stages: [
          { place: { name: 'Nantes', lat: 47.218, lng: -1.554 }, checkIn: today, checkOut: after(3) },
          { place: { name: 'Angers', lat: 47.47, lng: -0.55 }, checkIn: after(3), checkOut: after(6) },
        ],
      },
      token,
    );
    const tripId = created.result!.id;
    const trip = (await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as {
      invitation: string;
      stages: { id: string }[];
    };
    expect((await request('POST', `/trip-invitations/${trip.invitation}/join`, undefined, friend)).status).toBe(200);
    const [nantes, angers] = trip.stages.map(stage => stage.id);
    const events = `/trips/${tripId}/stages/${nantes}/events`;
    const sights = `/trips/${tripId}/stages/${nantes}/sights`;
    const read = async (path: string, who: string) =>
      (await (await request('GET', path, undefined, who)).json()) as {
        events?: { id: string }[];
        sights?: { id: string }[];
      };

    const first = (await (await request('GET', events, undefined, token)).json()) as {
      events: { id: string; underway: boolean; weather: unknown; wet: boolean }[];
    };
    expect(first.events.map(e => e.id)).toEqual(['market', 'concert']);
    // No forecast is configured here: the events are answered without the weather, never refused for it.
    expect(first.events[1]).toMatchObject({ underway: false, weather: null, wet: false });

    // The concert kept on a day of the next stage is not proposed in Nantes either.
    await command(
      'POST',
      `/trips/${tripId}/visits`,
      { visits: [{ title: 'Concert au château', day: after(4) }] },
      token,
    );
    expect((await read(events, token)).events!.map(e => e.id)).toEqual(['market']);

    // The owner passes the market and the park: gone for them, on this stage only; their friend still sees them.
    expect((await request('POST', `/trips/${tripId}/stages/${nantes}/proposals/market/pass`)).status).toBe(401);
    const passed = await command('POST', `/trips/${tripId}/stages/${nantes}/proposals/market/pass`, undefined, token);
    expect(passed).toMatchObject({ status: 'SUCCESS', result: { id: 'market' } });
    await command('POST', `/trips/${tripId}/stages/${nantes}/proposals/park/pass`, undefined, token);
    expect((await read(events, token)).events!.map(e => e.id)).toEqual([]);
    expect((await read(events, friend)).events!.map(e => e.id)).toEqual(['market']);
    expect((await read(sights, token)).sights!.map(s => s.id)).toEqual(['bistro', 'museum']);
    expect((await read(sights, friend)).sights!.map(s => s.id)).toEqual(['bistro', 'museum', 'park']);
    expect((await read(`/trips/${tripId}/stages/${angers}/events`, token)).events!.map(e => e.id)).toContain('market');
    // Asked back, what the owner passed here is proposed again; asked farther, every circle is three times as wide (the owner,
    // 1 January 2027).
    expect((await read(`${events}?again=true`, token)).events!.map(e => e.id)).toEqual(['market']);
    expect((await read(`${sights}?again=true`, token)).sights!.map(s => s.id)).toEqual(['bistro', 'museum', 'park']);
    asked.length = 0;
    await read(`${events}?wider=true`, token);
    await read(`${sights}?wider=true`, token);
    expect(asked.map(a => a.query.get('geo_distance')!.split(',')[2]).sort()).toEqual(['30km', '45km', '9km']);

    // An id no source gives is refused by name; a stranger is not a member.
    const invalid = await command('POST', `/trips/${tripId}/stages/${nantes}/proposals/a%20b/pass`, undefined, token);
    expect(invalid).toMatchObject({ status: 'ERROR', error: 'InvalidProposal' });
    const stranger = await account(`passes-stranger-${Date.now()}@example.com`);
    const refused = await command(
      'POST',
      `/trips/${tripId}/stages/${nantes}/proposals/market/pass`,
      undefined,
      stranger,
    );
    expect(refused).toMatchObject({ status: 'ERROR', error: 'NotATripMember' });
  });

  it('keeps an outing chosen on one of its days and at a time within its hours, and moves it only within them (the storm fresh-proposals)', async () => {
    const token = await account(`moves-${Date.now()}@example.com`);
    const created = await command(
      'POST',
      '/trips',
      {
        name: 'Loire',
        from: today,
        to: after(4),
        stages: [{ place: { name: 'Nantes', lat: 47.218, lng: -1.554 }, checkIn: today, checkOut: after(4) }],
      },
      token,
    );
    const tripId = created.result!.id;
    const window = [after(1), after(2)].map(day => ({ day, opens: '14:00', closes: '18:00' }));
    const kept = await command(
      'POST',
      `/trips/${tripId}/visits`,
      { visits: [{ title: 'Foire', kind: 'shopping', day: after(1), time: '15:30', window }] },
      token,
    );
    expect(kept.status).toBe('SUCCESS');
    const read = async () =>
      (await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as {
        visits: { id: string; day: string; time: string | null; window: unknown }[];
      };
    const [visit] = (await read()).visits;
    expect(visit).toMatchObject({ day: after(1), time: '15:30', window });

    // Moved to its other day, later in its hours: done. Outside its days or its hours: refused, and it stays where it was.
    const path = `/trips/${tripId}/visits/${visit.id}`;
    expect((await command('PATCH', path, { day: after(2), time: '17:00' }, token)).status).toBe('SUCCESS');
    expect(await command('PATCH', path, { day: after(3) }, token)).toMatchObject({
      status: 'ERROR',
      error: 'VisitOutsideItsHours',
    });
    expect(await command('PATCH', path, { time: '19:00' }, token)).toMatchObject({
      status: 'ERROR',
      error: 'VisitOutsideItsHours',
    });
    expect((await read()).visits[0]).toMatchObject({ day: after(2), time: '17:00', window });

    // A visit written by hand keeps no hours: it moves to any day of the trip.
    await command('POST', `/trips/${tripId}/visits`, { visits: [{ title: 'Port', day: today }] }, token);
    const port = (await read()).visits.find(v => v.window === null)!;
    expect(
      (await command('PATCH', `/trips/${tripId}/visits/${port.id}`, { day: after(3), time: '07:00' }, token)).status,
    ).toBe('SUCCESS');
    // Never to a moment already gone: today at midnight is past, wherever the place (Nantes is ahead of UTC); it stays where it was.
    expect(
      await command('PATCH', `/trips/${tripId}/visits/${port.id}`, { day: today, time: '00:00' }, token),
    ).toMatchObject({ status: 'ERROR', error: 'VisitInThePast' });
    expect((await read()).visits.find(v => v.id === port.id)).toMatchObject({ day: after(3), time: '07:00' });
  });
});
