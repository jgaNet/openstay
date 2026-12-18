import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A search within a journey over HTTP (ADR 175): the listings a journey from a point reaches in time, each with its minutes, the
 * quickest first when sorted by distance. openrouteservice is a fake: a minute a hundredth of a degree north of the point (a home is shown up to 100 m from its own, which the rounding hides), and an
 * error on foot, which the search answers as a refusal.
 */
const KEY = 'ors-test-key';
const asked: { profile: string; key: string | undefined }[] = [];
let ors: Server;
/** Navitia is a fake too: one band, the 45 minutes north of the point up to 44.3°, whatever the time. */
const timetables: URLSearchParams[] = [];
let navitia: Server;

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  ors = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const profile = (request.url ?? '').replace('/v2/matrix/', '');
      asked.push({ profile, key: request.headers.authorization });
      if (request.headers.authorization !== KEY || profile === 'foot-walking')
        return void response.writeHead(403).end('{}');
      const { locations } = JSON.parse(raw) as { locations: [number, number][] };
      const [, from] = locations[0];
      const durations = [locations.slice(1).map(([, latitude]) => Math.round(Math.abs(latitude - from) * 100) * 60)];
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ durations }));
    });
  });
  await new Promise<void>(resolve => ors.listen(0, '127.0.0.1', resolve));
  navitia = createServer((request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? '/', 'http://navitia');
    timetables.push(url.searchParams);
    if (request.headers.authorization !== KEY || url.pathname !== '/coverage/sncf/isochrones')
      return void response.writeHead(401).end('{}');
    const ring = [
      [2.9, 43.99],
      [3.1, 43.99],
      [3.1, 44.3],
      [2.9, 44.3],
      [2.9, 43.99],
    ];
    const isochrones = [{ min_duration: 0, max_duration: 2700, geojson: { type: 'Polygon', coordinates: [ring] } }];
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ isochrones }));
  });
  await new Promise<void>(resolve => navitia.listen(0, '127.0.0.1', resolve));
  app = await createApplication({
    openRouteServiceApiKey: KEY,
    openRouteServiceUrl: `http://127.0.0.1:${(ors.address() as AddressInfo).port}`,
    navitiaApiKey: KEY,
    navitiaUrl: `http://127.0.0.1:${(navitia.address() as AddressInfo).port}/coverage/sncf`,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  ors.close();
  navitia.close();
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

async function settled(operationId: string, token?: string): Promise<{ status: string; result?: { id: string } }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; result?: { id: string } };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token?: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function host(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['host'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

const flat = {
  city: 'Journeyville',
  capacity: 4,
  nightlyPrice: 9000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
};

describe('a search within a journey (ADR 175)', () => {
  it('keeps the listings reached in time with their minutes, the quickest first, and refuses one the service cannot time', async () => {
    const token = await host('host.journey@example.com');
    const placed: Record<string, string> = {};
    for (const [title, latitude] of [
      ['Twenty minutes', 44.2],
      ['Five minutes', 44.05],
      ['Forty minutes', 44.4],
    ] as const) {
      const id = ((await command('POST', '/listings', { ...flat, title }, token)).result as { id: string }).id;
      await command('PUT', `/listings/${id}/location`, { latitude, longitude: 3 }, token);
      await command('POST', `/listings/${id}/publish`, undefined, token);
      placed[title] = id;
    }

    const found = await request('GET', '/listings?travelFrom=44,3&travelMinutes=30&sort=distance');
    expect(found.status).toBe(200);
    expect(found.headers.get('x-order')).toBe('distance');
    const listings = (await found.json()) as { id: string; travelMinutes: number }[];
    expect(listings.map(each => [each.id, each.travelMinutes])).toEqual([
      [placed['Five minutes'], 5],
      [placed['Twenty minutes'], 20],
    ]);
    expect(asked.at(-1)).toEqual({ profile: 'driving-car', key: KEY });

    const plain = (await (await request('GET', '/listings?city=Journeyville')).json()) as Record<string, unknown>[];
    expect(plain.every(each => !('travelMinutes' in each))).toBe(true);

    const refused = await request('GET', '/listings?travelFrom=44,3&travelMinutes=240&travelMode=walking');
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: 'TravelTimesUnavailable' });
    // By public transport, the timetables' band: "at most 45 minutes", leaving on the morning of the arrival.
    const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
    const byTrain = await request(
      'GET',
      `/listings?travelFrom=44,3&travelMinutes=60&travelMode=transit&checkIn=${day(30)}&checkOut=${day(32)}`,
    );
    expect(byTrain.status).toBe(200);
    const trains = (await byTrain.json()) as { id: string; travelMinutes: number }[];
    expect(trains.map(each => [each.id, each.travelMinutes]).sort()).toEqual(
      [
        [placed['Five minutes'], 45],
        [placed['Twenty minutes'], 45],
      ].sort(),
    );
    expect(timetables.at(-1)?.get('datetime')).toBe(`${day(30).replace(/-/g, '')}T090000`);
    expect(timetables.at(-1)?.get('from')).toBe('3;44');
    const partial = await request('GET', '/listings?city=Journeyville&travelMinutes=30');
    expect(await partial.json()).toMatchObject({ error: 'TravelPartial' });
  });
});
