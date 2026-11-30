import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { loadExposures } from './exposure';
import { operations } from './operations';
import { OpenStayMcpServer, refusalOf, type McpSession } from './OpenStayMcpServer';

/**
 * The MCP channel, end to end (ADR 99): one application, booted as every suite boots it, served over HTTP and over
 * MCP at once; the data made over HTTP as any client makes it; each tool held to its REST answer (parity), to its
 * schema (contract), and to the contract's refusals (a signed-in operation refused to an anonymous session, a body
 * of the wrong shape refused by name, a rule's refusal under its name). The MCP client is the SDK's, over an
 * in-memory transport, which is what a STDIO or HTTP transport carries.
 */
let app: FastifyApplication;
let api: string;
const exposures = loadExposures(process.cwd());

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

/** An MCP client connected to a server over the application, as the session's caller. */
async function mcp(
  session: McpSession = {},
): Promise<{ client: Client; server: OpenStayMcpServer; close(): Promise<void> }> {
  const server = new OpenStayMcpServer({
    application: app,
    exposures,
    operations,
    logger: new ConsoleLogger({ debug: false }),
    session,
    info: { name: 'openstay', version: 'test' },
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'openstay-suite', version: 'test' });
  await client.connect(clientTransport);
  return {
    client,
    server,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

const structured = (result: unknown) =>
  (result as { structuredContent?: unknown }).structuredContent as Record<string, unknown>;
const textOf = (resource: { contents: unknown[] }) => (resource.contents[0] as { text: string }).text;
const refusal = (result: unknown) => refusalOf(result as { isError?: boolean; content?: unknown[] });

describe('the MCP channel', () => {
  let hostToken: string;
  let hostId: string;
  let listingId: string;
  const city = `Mcpville-${Date.now()}`;
  /** The point the host sets: an assistant reads it moved, as the site does (ADR 110). */
  const PLACED = { latitude: 38.7071, longitude: -9.1355 };
  const movedFromPlaced = (location: unknown) => {
    const { latitude, longitude, withinMetres } = location as {
      latitude: number;
      longitude: number;
      withinMetres: number;
    };
    expect(withinMetres).toBe(100);
    expect({ latitude, longitude }).not.toEqual(PLACED);
    const metresNorth = (latitude - PLACED.latitude) * 111_195;
    const metresEast = (longitude - PLACED.longitude) * 111_195 * Math.cos((PLACED.latitude * Math.PI) / 180);
    expect(Math.hypot(metresNorth, metresEast)).toBeLessThanOrEqual(100);
  };

  beforeAll(async () => {
    ({ token: hostToken, id: hostId } = await account(`mcp-host-${Date.now()}@example.com`, ['host']));
    const drafted = await command(
      'POST',
      '/listings',
      {
        title: 'A place by the river',
        city,
        capacity: 3,
        nightlyPrice: 12000,
        cleaningFee: 1500,
        cancellationPolicy: 'flexible',
      },
      hostToken,
    );
    listingId = drafted.result!.id;
    await command('PUT', `/listings/${listingId}/location`, PLACED, hostToken);
    await command('POST', `/listings/${listingId}/publish`, undefined, hostToken);
  });

  it('serves one tool per fragment, with the route’s schemas, the same catalogue twice', async () => {
    const first = await mcp();
    const second = await mcp();
    const tools = (await first.client.listTools()).tools;
    expect(tools.map(tool => tool.name).sort()).toEqual(exposures.map(exposure => exposure.mcp.name).sort());
    expect(JSON.stringify(tools)).toBe(JSON.stringify((await second.client.listTools()).tools));
    const search = tools.find(tool => tool.name === 'search_accommodations')!;
    expect(search.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true, destructiveHint: false });
    expect(Object.keys(search.inputSchema.properties as object)).toEqual(
      expect.arrayContaining(['city', 'checkIn', 'guests', 'language']),
    );
    expect(search.outputSchema).toMatchObject({ type: 'object', required: ['order', 'listings'] });
    const quote = tools.find(tool => tool.name === 'create_booking_quote')!;
    expect(quote.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: false });
    expect(quote.inputSchema.required).toEqual(['listingId', 'checkIn', 'checkOut', 'guests']);
    // The host's photos (feature listing-photos): commands, not idempotent, with the route's shapes and the result the operation answers.
    const addPhoto = tools.find(tool => tool.name === 'add_listing_photo')!;
    expect(addPhoto.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: false });
    expect(addPhoto.inputSchema.required).toEqual(['listingId', 'url']);
    expect(addPhoto.outputSchema).toMatchObject({ required: ['id', 'url', 'type', 'size', 'addedAt'] });
    expect(tools.find(tool => tool.name === 'reorder_listing_photos')!.inputSchema.required).toEqual([
      'listingId',
      'photoIds',
    ]);
    expect(tools.find(tool => tool.name === 'remove_listing_photo')!.inputSchema.required).toEqual([
      'listingId',
      'photoId',
    ]);
    await first.close();
    await second.close();
  });

  it('answers a search as the REST API answers it (parity), and in its stated order', async () => {
    const { client, close } = await mcp();
    const result = await client.callTool({ name: 'search_accommodations', arguments: { city } });
    expect(result.isError).toBeFalsy();
    const rest = await request('GET', `/listings?city=${encodeURIComponent(city)}`);
    expect(rest.status).toBe(200);
    expect(structured(result)).toEqual({ order: rest.headers.get('x-order'), listings: await rest.json() });
    expect((structured(result).listings as { id: string }[]).map(listing => listing.id)).toEqual([listingId]);
    movedFromPlaced((structured(result).listings as { location: unknown }[])[0].location);
    await close();
  });

  it('answers an accommodation, its nights and its reviews as REST does, and through the resources', async () => {
    const { client, close } = await mcp();
    const details = await client.callTool({ name: 'get_accommodation_details', arguments: { listingId } });
    expect(structured(details)).toEqual(await (await request('GET', `/listings/${listingId}`)).json());
    expect(structured(details)).toMatchObject({ id: listingId, city, nightlyPrice: 12000, cleaningFee: 1500 });
    movedFromPlaced(structured(details).location);

    const nights = await client.callTool({
      name: 'check_availability',
      arguments: { listingId, from: '2027-03-01', to: '2027-03-04' },
    });
    const restNights = await (
      await request('GET', `/listings/${listingId}/calendar?from=2027-03-01&to=2027-03-04`)
    ).json();
    expect(structured(nights)).toEqual({ items: restNights });
    expect((structured(nights).items as unknown[]).length).toBe(3);

    const reviews = await client.callTool({ name: 'get_accommodation_reviews', arguments: { listingId } });
    expect(structured(reviews)).toEqual({
      items: await (await request('GET', `/listings/${listingId}/reviews`)).json(),
    });
    const rating = await client.callTool({ name: 'get_host_rating', arguments: { hostId } });
    expect(structured(rating)).toEqual(await (await request('GET', `/hosts/${hostId}/rating`)).json());

    const resource = await client.readResource({ uri: `openstay://accommodations/${listingId}` });
    expect(JSON.parse(textOf(resource))).toEqual(structured(details));
    const availability = await client.readResource({
      uri: `openstay://accommodations/${listingId}/availability?from=2027-03-01&to=2027-03-04`,
    });
    expect(JSON.parse(textOf(availability))).toEqual(structured(nights));
    expect((await client.listResourceTemplates()).resourceTemplates.map(template => template.uriTemplate)).toEqual([
      'openstay://accommodations/{id}',
      'openstay://accommodations/{id}/availability{?from,to}',
      'openstay://accommodations/{id}/price{?checkIn,checkOut,guests,children,code}',
      'openstay://platform/fees/{month}',
    ]);
    await close();
  });

  it('answers the platform’s figures and rates as REST does', async () => {
    const { client, close } = await mcp();
    const fees = await client.callTool({ name: 'get_platform_fees', arguments: { month: '2027-01' } });
    expect(structured(fees)).toEqual(await (await request('GET', '/transparency?month=2027-01')).json());
    const rates = await client.callTool({ name: 'get_exchange_rates', arguments: {} });
    expect(structured(rates)).toEqual(await (await request('GET', '/rates')).json());
    expect(JSON.parse(textOf(await client.readResource({ uri: 'openstay://platform/rates' })))).toEqual(
      structured(rates),
    );
    await close();
  });

  it('refuses the shape of an input by name, before anything runs, as the transport refuses a body', async () => {
    const { client, close } = await mcp();
    const result = await client.callTool({ name: 'check_availability', arguments: { listingId, from: 3 } });
    expect(result.isError).toBe(true);
    expect(refusal(result)).toMatchObject({ error: 'InvalidInput', status: 400 });
    const unknown = await client.callTool({ name: 'book_everything', arguments: {} });
    expect(refusal(unknown)).toMatchObject({ error: 'UnknownTool', status: 404 });
    await close();
  });

  it('answers a rule’s refusal under its name, with the status the same refusal has over REST', async () => {
    const { client, close } = await mcp();
    const result = await client.callTool({
      name: 'get_accommodation_details',
      arguments: { listingId: '00000000-0000-4000-8000-000000000000' },
    });
    expect(result.isError).toBe(true);
    const refused = refusal(result)!;
    const rest = await request('GET', '/listings/00000000-0000-4000-8000-000000000000');
    expect(refused.status).toBe(rest.status);
    expect(refused.error).toBe('NotFound');
    await close();
  });

  it('refuses the quote to an anonymous session at the transport (401), and nothing is published', async () => {
    const { client, close } = await mcp();
    const result = await client.callTool({
      name: 'create_booking_quote',
      arguments: { listingId, checkIn: '2027-03-01', checkOut: '2027-03-04', guests: 2 },
    });
    expect(result.isError).toBe(true);
    expect(refusal(result)).toMatchObject({ error: 'AuthenticationRequired', status: 401 });
    const quotes = await request('GET', '/quotes/mine', undefined, hostToken);
    expect(await quotes.json()).toEqual([]);
    await close();
  });

  it('refuses the photos’ tools to an anonymous session at the transport (401), and nothing is published', async () => {
    const { client, close } = await mcp();
    for (const call of [
      { name: 'add_listing_photo', arguments: { listingId, url: 'https://img.example/room.jpg' } },
      { name: 'reorder_listing_photos', arguments: { listingId, photoIds: [] } },
      { name: 'remove_listing_photo', arguments: { listingId, photoId: 'photo-1' } },
    ]) {
      const result = await client.callTool(call);
      expect(result.isError).toBe(true);
      expect(refusal(result)).toMatchObject({ error: 'AuthenticationRequired', status: 401 });
    }
    const listing = (await (await request('GET', `/listings/${listingId}`)).json()) as { photos: unknown[] };
    expect(listing.photos).toEqual([]);
    await close();
  });

  it('prices a stay for anyone, as REST does, with the lines a quote would carry (ADR 102)', async () => {
    const { client, close } = await mcp();
    const result = await client.callTool({
      name: 'calculate_total_price',
      arguments: { listingId, checkIn: '2027-03-01', checkOut: '2027-03-04', guests: '2' },
    });
    expect(result.isError).toBeFalsy();
    const price = structured(result) as { total: number; nights: number; lines: unknown[]; at: string };
    const rest = await request('GET', `/listings/${listingId}/price?checkIn=2027-03-01&checkOut=2027-03-04&guests=2`);
    expect(rest.status).toBe(200);
    expect({ ...price, at: 'read' }).toEqual({ ...((await rest.json()) as object), at: 'read' });
    expect(price).toMatchObject({ listingId, nights: 3, currency: 'EUR', total: 3 * 12000 + 1500 });
    const resource = await client.readResource({
      uri: `openstay://accommodations/${listingId}/price?checkIn=2027-03-01&checkOut=2027-03-04&guests=2`,
    });
    expect(JSON.parse(textOf(resource))).toMatchObject({ total: price.total, lines: price.lines });
    const refused = await client.callTool({
      name: 'calculate_total_price',
      arguments: { listingId, checkIn: '2027-03-04', checkOut: '2027-03-01', guests: '2' },
    });
    expect(refusal(refused)).toMatchObject({ error: 'NoNight', status: 400 });
    await close();
  });

  it('quotes a stay for a signed-in traveller, waited for, and answers the quote REST reads', async () => {
    const traveller = await account(`mcp-traveller-${Date.now()}@example.com`, ['traveller']);
    const { client, close } = await mcp({ auth: { subjectId: traveller.id, role: 'USER' } });
    const result = await client.callTool({
      name: 'create_booking_quote',
      arguments: { listingId, checkIn: '2027-03-01', checkOut: '2027-03-04', guests: 2 },
    });
    expect(result.isError).toBeFalsy();
    const quote = structured(result) as { id: string; total: number; nights: number; validUntil: string };
    expect(quote).toMatchObject({ listingId, nights: 3, currency: 'EUR' });
    expect(quote.total).toBe(3 * 12000 + 1500);
    const rest = await (await request('GET', `/quotes/${quote.id}`, undefined, traveller.token)).json();
    expect(quote).toEqual(rest);
    await close();
  });

  it('serves the hotels: a host opens and fills an establishment, a traveller searches it and is allotted rooms, as REST answers', async () => {
    const host = await account(`mcp-hotel-${Date.now()}@example.com`, ['host']);
    await command(
      'PUT',
      '/hosts/me/trader',
      { legalName: 'Hotel Mcp Lda', registrationNumber: 'PT 1', address: 'Rua 1' },
      host.token,
    );
    const organisationId = (await command('POST', '/organisations', { name: 'Hotel Mcp' }, host.token)).result!.id;
    const hotelCity = `Mcphotel-${Date.now()}`;
    const asHost = await mcp({ auth: { subjectId: host.id, role: 'USER' } });
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await asHost.client.callTool({ name, arguments: args });
      expect(result.isError).toBeFalsy();
      return structured(result);
    };
    const { id: establishmentId } = (await call('open_establishment', {
      organisationId,
      name: 'Hotel Mcp',
      description: '',
      address: 'Rua 1',
      city: hotelCity,
      country: 'PT',
    })) as { id: string };
    await command('POST', `/establishments/${establishmentId}/publish`, undefined, host.token);
    const { id: roomTypeId } = (await call('add_room_type', {
      establishmentId,
      name: 'Double',
      description: 'Two guests',
      capacity: 2,
      nightlyPrice: 9000,
    })) as { id: string };
    const { unitIds } = (await call('add_units', { establishmentId, roomTypeId, count: 2 })) as { unitIds: string[] };
    expect(unitIds).toHaveLength(2);
    expect(await call('set_room_type_price', { establishmentId, roomTypeId, nightlyPrice: 9500 })).toEqual({
      id: roomTypeId,
    });
    expect(
      await call('block_units', { establishmentId, roomTypeId, count: 1, from: '2027-04-01', to: '2027-04-02' }),
    ).toEqual({ unitIds: [unitIds[0]], from: '2027-04-01', to: '2027-04-02' });
    await asHost.close();

    const anonymous = await mcp();
    const search = await anonymous.client.callTool({
      name: 'search_room_types',
      arguments: { city: hotelCity, from: '2027-04-01', to: '2027-04-02', guests: '2' },
    });
    const rest = await request(
      'GET',
      `/room-types?city=${encodeURIComponent(hotelCity)}&from=2027-04-01&to=2027-04-02&guests=2`,
    );
    expect(structured(search)).toEqual({ items: await rest.json() });
    expect((structured(search).items as { freeUnits: number }[])[0].freeUnits).toBe(1);
    const type = await anonymous.client.callTool({ name: 'get_room_type', arguments: { establishmentId, roomTypeId } });
    expect(structured(type)).toEqual(
      await (await request('GET', `/establishments/${establishmentId}/room-types/${roomTypeId}`)).json(),
    );
    const refused = await anonymous.client.callTool({
      name: 'allot_rooms',
      arguments: { roomTypeId, rooms: 1, from: '2027-04-01', to: '2027-04-02', guests: 1 },
    });
    expect(refusal(refused)).toMatchObject({ error: 'AuthenticationRequired', status: 401 });
    await anonymous.close();

    const traveller = await account(`mcp-hotel-traveller-${Date.now()}@example.com`, ['traveller']);
    const asTraveller = await mcp({ auth: { subjectId: traveller.id, role: 'USER' } });
    const allotted = await asTraveller.client.callTool({
      name: 'allot_rooms',
      arguments: { roomTypeId, rooms: 1, from: '2027-04-01', to: '2027-04-02', guests: 2 },
    });
    expect(structured(allotted)).toMatchObject({ unitIds: [unitIds[1]] });
    const full = await asTraveller.client.callTool({
      name: 'allot_rooms',
      arguments: { roomTypeId, rooms: 2, from: '2027-04-01', to: '2027-04-02', guests: 2 },
    });
    expect(refusal(full)).toMatchObject({ error: 'NotEnoughFreeUnits' });
    await asTraveller.close();
  });

  it('offers the prompt that sequences the tools and decides nothing', async () => {
    const { client, close } = await mcp();
    expect((await client.listPrompts()).prompts.map(prompt => prompt.name)).toEqual(['find_best_value_accommodation']);
    const prompt = await client.getPrompt({
      name: 'find_best_value_accommodation',
      arguments: { city, checkIn: '2027-03-01', checkOut: '2027-03-04', guests: '2' },
    });
    const text = (prompt.messages[0].content as { text: string }).text;
    expect(text).toContain('search_accommodations');
    expect(text).toContain('Book nothing');
    await close();
  });
});
