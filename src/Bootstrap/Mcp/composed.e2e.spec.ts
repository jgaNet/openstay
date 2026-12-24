import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { loadExposures } from './exposure';
import { operations } from './operations';
import { AkosteMcpServer, refusalOf, type McpSession } from './AkosteMcpServer';
import { addDays } from './composed';

/**
 * The assistant's composed tools, end to end (ADR 171): what is due for a person, the free dates of a period, places side by side
 * and a host's prices, each answered by the transport from the server's own tools asked as the caller, over data made through the
 * REST API as any client makes it. The server reads Akoste's date from the clock it is given.
 */
let app: FastifyApplication;
let api: string;
const exposures = loadExposures(process.cwd());
const TODAY = new Date().toISOString().slice(0, 10);
const day = (days: number) => addDays(TODAY, days);

beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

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
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; result?: { id: string } };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  const record = await settled(((await accepted.json()) as { operationId: string }).operationId, token);
  expect(record.status).toBe('SUCCESS');
  return record;
}

async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

async function listing(token: string, city: string, title: string, nightlyPrice = 10000): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      { title, city, capacity: 4, nightlyPrice, cleaningFee: 2000, cancellationPolicy: 'flexible' },
      token,
    )
  ).result!.id;
  await command('PUT', `/listings/${id}/location`, { latitude: 45.76, longitude: 4.83 }, token);
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  return (await command('POST', '/bookings', { quoteId }, token)).result!.id;
}

async function mcp(session: McpSession = {}): Promise<{ client: Client; close(): Promise<void> }> {
  const server = new AkosteMcpServer({
    application: app,
    exposures,
    operations,
    logger: new ConsoleLogger({ debug: false }),
    session,
    info: { name: 'akoste', version: 'test' },
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'akoste-suite', version: 'test' });
  await client.connect(clientTransport);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

const structured = (result: unknown) =>
  (result as { structuredContent?: unknown }).structuredContent as Record<string, unknown>;
const refusal = (result: unknown) => refusalOf(result as { isError?: boolean; content?: unknown[] });

describe('the assistant’s composed tools (ADR 171)', () => {
  const city = `Composeville-${Date.now()}`;
  let host: { token: string; id: string };
  let traveller: { token: string; id: string };
  let first: string;
  let second: string;
  let bookingId: string;

  beforeAll(async () => {
    host = await account(`composed-host-${Date.now()}@example.com`, ['host']);
    traveller = await account(`composed-traveller-${Date.now()}@example.com`, ['traveller']);
    first = await listing(host.token, city, 'The blue house');
    second = await listing(host.token, city, 'The green barn', 8000);
    bookingId = await book(traveller.token, first, day(5), day(8));
  });

  it('lists them beside the operations’ tools, each with its schemas, and the views of those a view renders', async () => {
    const { client, close } = await mcp();
    const tools = (await client.listTools()).tools;
    for (const name of ['show_my_todo', 'search_flexible_dates', 'show_comparison', 'get_pricing_advice'])
      expect(tools.find(tool => tool.name === name)).toMatchObject({
        annotations: { readOnlyHint: true },
        _meta: { 'akoste/composed': true },
      });
    expect(tools.find(tool => tool.name === 'show_my_todo')!._meta).toMatchObject({
      'openai/outputTemplate': 'ui://akoste/my-todo-v1.html',
    });
    const resources = (await client.listResources()).resources.map(resource => resource.uri);
    expect(resources).toEqual(
      expect.arrayContaining(['ui://akoste/my-todo-v1.html', 'ui://akoste/comparison-v1.html']),
    );
    await close();
  });

  it('refuses what is due to an anonymous session at the transport (401), as any tool of a signed-in caller', async () => {
    const { client, close } = await mcp();
    const refused = await client.callTool({ name: 'show_my_todo', arguments: {} });
    expect(refusal(refused)).toMatchObject({ error: 'AuthenticationRequired', status: 401 });
    await close();
  });

  it('things to do today: refused by name when nowhere is known, then looked for around the place the client passes (ADR 233)', async () => {
    const { client, close } = await mcp({ auth: { subjectId: traveller.id, role: 'USER' } });
    const nowhere = await client.callTool({ name: 'show_things_to_do_today', arguments: {} });
    expect(refusal(nowhere)).toMatchObject({ error: 'PlaceUnknown', status: 422 });
    const located = await client.callTool({
      name: 'show_things_to_do_today',
      arguments: {},
      _meta: { 'openai/userLocation': { city: 'Mende', country: 'FR', latitude: 44.52, longitude: 3.5 } },
    });
    // Whatever the outings' source answers here, it was asked around the client's place: never PlaceUnknown.
    expect(refusal(located)?.error).not.toBe('PlaceUnknown');
    if (!refusal(located))
      expect(structured(located)).toMatchObject({
        around: { source: 'client', name: 'Mende' },
        place: { lat: 44.52, lng: 3.5 },
        from: TODAY,
        to: TODAY,
      });
    await close();
  });

  it('says what is due for a traveller: a booking confirmed and not paid, to pay before it lapses', async () => {
    const { client, close } = await mcp({ auth: { subjectId: traveller.id, role: 'USER' } });
    const due = structured(await client.callTool({ name: 'show_my_todo', arguments: {} }));
    expect(due.today).toBe(TODAY);
    expect(due.items).toEqual([
      expect.objectContaining({
        role: 'traveller',
        kind: 'pay',
        bookingId,
        listingId: first,
        title: 'The blue house',
        tool: 'get_booking_payment',
        approval: 'PayBooking',
      }),
    ]);
    await close();
  });

  it('says what is due for a host: the arrival instructions of a stay that starts soon, none written yet', async () => {
    const { client, close } = await mcp({ auth: { subjectId: host.id, role: 'USER' } });
    const due = structured(await client.callTool({ name: 'show_my_todo', arguments: {} }));
    expect(due.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'host',
          kind: 'arrival-instructions',
          bookingId,
          title: 'The blue house',
          dueBy: day(5),
          tool: 'set_arrival_instructions',
        }),
      ]),
    );
    await close();
  });

  it('finds the free stays of a period, each priced as the listing prices it, and leaves out a listing with none', async () => {
    const { client, close } = await mcp();
    const found = await client.callTool({
      name: 'search_flexible_dates',
      arguments: { city, from: day(3), to: day(12), nights: 3, guests: '2' },
    });
    expect(found.isError).toBeFalsy();
    const listings = structured(found).listings as {
      id: string;
      windows: { checkIn: string; checkOut: string; total: number }[];
    }[];
    const blue = listings.find(each => each.id === first)!;
    // The blue house is booked from day 5 to day 8: no three nights in a row are free before day 8.
    expect(blue.windows.map(window => window.checkIn)).toEqual([day(8)]);
    const green = listings.find(each => each.id === second)!;
    expect(green.windows).toEqual([
      expect.objectContaining({ checkIn: day(3), checkOut: day(6), total: expect.any(Number) }),
      expect.objectContaining({ checkIn: day(6), checkOut: day(9) }),
      expect.objectContaining({ checkIn: day(9), checkOut: day(12) }),
    ]);
    const wrong = await client.callTool({
      name: 'search_flexible_dates',
      arguments: { city, from: day(3), to: day(4), nights: 3 },
    });
    expect(refusal(wrong)).toMatchObject({ error: 'InvalidPeriod', status: 400 });
    await close();
  });

  it('puts places side by side, with the full price of the stay at each, or the rule that refused it', async () => {
    const { client, close } = await mcp();
    const compared = structured(
      await client.callTool({
        name: 'show_comparison',
        arguments: { listingIds: [first, second], checkIn: day(5), checkOut: day(7), guests: '2' },
      }),
    );
    const [blue, green] = compared.listings as { id: string; title: string; stay: Record<string, unknown> }[];
    expect(blue).toMatchObject({ id: first, title: 'The blue house', stay: { refused: expect.any(String) } });
    expect(green).toMatchObject({
      id: second,
      title: 'The green barn',
      stay: { total: expect.any(Number), nights: 2 },
    });
    await close();
  });

  it('advises a host on prices from their own calendars, and proposes the tools that would change them', async () => {
    const { client, close } = await mcp({ auth: { subjectId: host.id, role: 'USER' } });
    const advised = structured(await client.callTool({ name: 'get_pricing_advice', arguments: {} }));
    expect(advised).toMatchObject({ from: TODAY, to: day(60) });
    const advice = advised.advice as { listingId: string; kind: string; tool: string }[];
    expect(advice).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ listingId: second, kind: 'last-minute', tool: 'set_last_minute_discount' }),
        expect.objectContaining({ listingId: second, kind: 'long-stays', tool: 'set_discounts' }),
        expect.objectContaining({ listingId: second, kind: 'low-occupancy' }),
      ]),
    );
    const anonymous = await mcp();
    expect(refusal(await anonymous.client.callTool({ name: 'get_pricing_advice', arguments: {} }))).toMatchObject({
      error: 'AuthenticationRequired',
    });
    await anonymous.close();
    await close();
  });

  it('searches several places at once, each listing named by its place, a point with its radius', async () => {
    const other = `Elsewhere-${Date.now()}`;
    const third = await listing(host.token, other, 'The red mill');
    const { client, close } = await mcp();
    const found = structured(
      await client.callTool({
        name: 'search_places',
        arguments: { places: [{ city }, { city: other, label: 'The other town' }], guests: '2' },
      }),
    );
    const listings = found.listings as { id: string; place: string }[];
    // One from each place in turn.
    expect(listings.slice(0, 2).map(each => each.place)).toEqual([city, 'The other town']);
    expect(listings.find(each => each.id === third)?.place).toBe('The other town');
    expect(found.places).toEqual([
      { label: city, found: 2 },
      { label: 'The other town', found: 1 },
    ]);
    const around = structured(
      await client.callTool({
        name: 'search_places',
        arguments: { places: [{ latitude: 45.76, longitude: 4.83, radiusKm: 5, label: 'Lyon' }] },
      }),
    );
    expect((around.listings as { id: string }[]).map(each => each.id)).toEqual(
      expect.arrayContaining([first, second, third]),
    );
    await close();
  });

  it('widens a point’s radius when nothing is found, twice at most, and says how far; a city is never widened', async () => {
    const { client, close } = await mcp();
    // About 15.5 km north of the listings: 5 km finds nothing, 10 km neither, 20 km finds them.
    const widened = structured(
      await client.callTool({
        name: 'search_places',
        arguments: { places: [{ latitude: 45.9, longitude: 4.83, radiusKm: 5, label: 'North of Lyon' }] },
      }),
    );
    expect(widened.places).toEqual([{ label: 'North of Lyon', found: 3, widenedToKm: 20 }]);
    const kept = structured(
      await client.callTool({
        name: 'search_places',
        arguments: { places: [{ latitude: 45.9, longitude: 4.83, radiusKm: 5 }], widen: false },
      }),
    );
    expect(kept.listings).toEqual([]);
    const city = structured(
      await client.callTool({ name: 'search_places', arguments: { places: [{ city: 'Nowhere-at-all' }] } }),
    );
    expect(city.places).toEqual([{ label: 'Nowhere-at-all', found: 0 }]);
    const wrong = await client.callTool({ name: 'search_places', arguments: { places: [{ label: 'nowhere' }] } });
    expect(refusal(wrong)).toMatchObject({ error: 'InvalidPlace', status: 400 });
    await close();
  });

  it('finds free dates across a flexible place', async () => {
    const { client, close } = await mcp();
    const found = structured(
      await client.callTool({
        name: 'search_flexible_dates',
        arguments: {
          places: [{ latitude: 45.76, longitude: 4.83, radiusKm: 10 }],
          from: day(20),
          to: day(24),
          nights: 3,
        },
      }),
    );
    expect((found.listings as { id: string }[]).map(each => each.id)).toEqual(expect.arrayContaining([first, second]));
    expect(found.places).toEqual([expect.objectContaining({ found: expect.any(Number) })]);
    await close();
  });

  it('plans a trip: each stage on its own dates, with the accommodations free then, priced, and the trip’s cheapest total', async () => {
    const next = `Tripville-${Date.now()}`;
    const mill = await listing(host.token, next, 'The yellow mill', 9000);
    const { client, close } = await mcp();
    const planned = structured(
      await client.callTool({
        name: 'plan_trip',
        arguments: {
          start: day(5),
          stages: [
            { city, nights: 2 },
            { city: next, nights: 3, label: 'The next town' },
          ],
          guests: '2',
        },
      }),
    );
    expect(planned).toMatchObject({ start: day(5), end: day(10), nights: 5, guests: '2' });
    const [first_, second_] = planned.stages as {
      label: string;
      checkIn: string;
      checkOut: string;
      options: { id: string; total: number; currency: string }[];
    }[];
    // The blue house is booked from day 5 to day 8: only the green barn takes the first stage.
    expect(first_).toMatchObject({ label: city, checkIn: day(5), checkOut: day(7) });
    expect(first_.options.map(option => option.id)).toEqual([second]);
    expect(second_).toMatchObject({ label: 'The next town', checkIn: day(7), checkOut: day(10) });
    expect(second_.options.map(option => option.id)).toEqual([mill]);
    expect(planned.cheapest).toEqual({
      total: first_.options[0].total + second_.options[0].total,
      currency: first_.options[0].currency,
    });
    const past = await client.callTool({
      name: 'plan_trip',
      arguments: {
        start: day(-1),
        stages: [
          { city, nights: 2 },
          { city: next, nights: 2 },
        ],
      },
    });
    expect(refusal(past)).toMatchObject({ error: 'InvalidTrip', status: 400 });
    await close();
  });
});
