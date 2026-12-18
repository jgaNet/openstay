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
/**
 * The timetable is published by a fake too, as a GTFS zip (ADR 177): a train every ten minutes of the day from the point's station
 * (44°, 3°) to a station a degree north (45°, 3°), ten minutes away, running on every day of the next two months.
 */
const timetableAsked: string[] = [];
let timetable: Server;

function zipOf(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text, 'utf8');
    const nameBytes = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

function feed(): Buffer {
  const hhmm = (minutes: number) =>
    `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`;
  const trips: string[] = [];
  const calls: string[] = [];
  for (let minutes = 0; minutes < 24 * 60; minutes += 10) {
    trips.push(`r,EVERY,T${minutes}`);
    calls.push(
      `T${minutes},${hhmm(minutes)},${hhmm(minutes)},S,1`,
      `T${minutes},${hhmm(minutes + 10)},${hhmm(minutes + 10)},N,2`,
    );
  }
  const days = Array.from({ length: 62 }, (_, i) =>
    new Date(Date.now() + (i - 1) * 86_400_000).toISOString().slice(0, 10).replace(/-/g, ''),
  );
  return zipOf({
    'agency.txt': 'agency_id,agency_name,agency_url,agency_timezone\n1,Rail,https://rail.example,Europe/Paris\n',
    'stops.txt':
      'stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station\nS,South,44.0,3.0,0,\nN,North,45.0,3.0,0,\n',
    'trips.txt': ['route_id,service_id,trip_id', ...trips].join('\n'),
    'stop_times.txt': ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...calls].join('\n'),
    'calendar_dates.txt': ['service_id,date,exception_type', ...days.map(day => `EVERY,${day},1`)].join('\n'),
  });
}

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
  const zip = feed();
  timetable = createServer((request: IncomingMessage, response: ServerResponse) => {
    timetableAsked.push(request.url ?? '');
    response.writeHead(200, { 'content-type': 'application/zip', 'content-length': zip.length }).end(zip);
  });
  await new Promise<void>(resolve => timetable.listen(0, '127.0.0.1', resolve));
  app = await createApplication({
    openRouteServiceApiKey: KEY,
    openRouteServiceUrl: `http://127.0.0.1:${(ors.address() as AddressInfo).port}`,
    transitTimetableUrl: `http://127.0.0.1:${(timetable.address() as AddressInfo).port}/gtfs.zip`,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  ors.close();
  timetable.close();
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
      ['By train', 45.0],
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
    // By public transport, from the published timetable, leaving on the morning of the arrival: the station a degree north is ten
    // minutes away, a train every ten; the listings near the start are reached from its station by car; the one 44 km away is not.
    const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
    const byTrain = await request(
      'GET',
      `/listings?travelFrom=44,3&travelMinutes=60&travelMode=transit&checkIn=${day(30)}&checkOut=${day(32)}`,
    );
    expect(byTrain.status).toBe(200);
    const minutes = new Map(
      ((await byTrain.json()) as { id: string; travelMinutes: number }[]).map(each => [each.id, each.travelMinutes]),
    );
    expect(minutes.get(placed['By train'])).toBeGreaterThanOrEqual(10);
    expect(minutes.get(placed['By train'])).toBeLessThanOrEqual(22);
    // 5.6 km by car: ten minutes and 7.2 km at 45 km/h; 22 km: ten minutes and 29 km.
    expect(minutes.get(placed['Five minutes'])).toBe(20);
    expect(minutes.get(placed['Twenty minutes'])).toBe(49);
    expect(minutes.has(placed['Forty minutes'])).toBe(false);
    // Loaded once, at the first journey by public transport, and kept.
    await request('GET', '/listings?travelFrom=44,3&travelMinutes=60&travelMode=transit');
    expect(timetableAsked).toEqual(['/gtfs.zip']);
    const partial = await request('GET', '/listings?city=Journeyville&travelMinutes=30');
    expect(await partial.json()).toMatchObject({ error: 'TravelPartial' });
  });
});
