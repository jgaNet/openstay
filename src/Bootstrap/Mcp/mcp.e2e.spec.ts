import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { loadExposures } from './exposure';
import { operations } from './operations';
import { AkosteMcpServer, refusalOf, type McpSession } from './AkosteMcpServer';

/**
 * The MCP channel, end to end (ADR 99): one application, booted as every suite boots it, served over HTTP and over
 * MCP at once; the data made over HTTP as any client makes it; each tool held to its REST answer (parity), to its
 * schema (contract), and to the contract's refusals (a signed-in operation refused to an anonymous session, a body
 * of the wrong shape refused by name, a rule's refusal under its name); an agent's session held to the scopes its
 * fragments name and to the account's delegation (ADR 104). The MCP client is the SDK's, over an in-memory transport,
 * which is what a STDIO or HTTP transport carries.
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
): Promise<{ client: Client; server: AkosteMcpServer; close(): Promise<void> }> {
  const server = new AkosteMcpServer({
    application: app,
    exposures,
    operations,
    logger: new ConsoleLogger({ debug: false }),
    session,
    info: { name: 'akoste', version: 'test' },
    api: () => api,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'akoste-suite', version: 'test' });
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
  /** The point the host sets: an assistant reads it moved, as the site does (ADR 115). */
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

  it('serves one tool per fragment, with the route’s schemas, and the guide, the same catalogue twice', async () => {
    const first = await mcp();
    const second = await mcp();
    const tools = (await first.client.listTools()).tools;
    // The suite's client declares no view (ADR 217): a view's second tool, whose operation another tool reads, is not listed.
    const read = new Set(exposures.filter(exposure => !exposure.mcp.ui).map(exposure => exposure.operation));
    expect(tools.map(tool => tool.name).sort()).toEqual(
      [
        ...exposures
          .filter(exposure => !exposure.mcp.ui || !read.has(exposure.operation))
          .map(exposure => exposure.mcp.name),
        'get_akoste_guide',
        'show_my_todo',
        'search_places',
        'search_flexible_dates',
        'show_comparison',
        'get_pricing_advice',
        'plan_trip',
        'what_to_do_now',
        'show_things_to_do_today',
        'get_assistant_journal',
      ].sort(),
    );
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
    // The photo is an address, or a file the host sent where the client passes files (ADR 130): ChatGPT reads the argument by `_meta`.
    expect(addPhoto.inputSchema.required).toEqual(['listingId']);
    expect(Object.keys(addPhoto.inputSchema.properties ?? {})).toEqual(['listingId', 'url', 'file']);
    expect(addPhoto._meta).toMatchObject({ 'openai/fileParams': ['file'] });
    expect(tools.find(tool => tool.name === 'open_photo_upload_link')!.inputSchema.required).toEqual(['listingId']);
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

  it('says of each tool, as data in its _meta, who may call it and what the fragment decided; the description is the person’s (ADR 113)', async () => {
    const { client, close } = await mcp();
    const tools = (await client.listTools()).tools;
    const search = tools.find(tool => tool.name === 'search_accommodations')!;
    expect(search._meta).toEqual({
      securitySchemes: [{ type: 'noauth' }],
      'openai/toolInvocation/invoking': 'Search accommodations…',
      'openai/toolInvocation/invoked': 'Search accommodations: done',
      'akoste/context': 'Booking',
      'akoste/operation': 'SearchListings',
      'akoste/risk': 'L0',
      'akoste/approval': 'none',
    });
    const quote = tools.find(tool => tool.name === 'create_booking_quote')!;
    expect(quote._meta).toMatchObject({
      securitySchemes: [{ type: 'oauth2', scopes: ['booking:write'] }],
      'akoste/risk': 'L2',
    });
    expect(tools.find(tool => tool.name === 'confirm_booking')!._meta).toMatchObject({
      securitySchemes: [{ type: 'oauth2', scopes: ['booking:write'] }],
      'akoste/risk': 'L3',
      'akoste/approval': 'required',
    });
    // The one read of the account is the profile; no other tool is.
    expect(tools.filter(tool => tool._meta?.['openai/profile']).map(tool => tool.name)).toEqual(['get_my_account']);
    for (const tool of tools) {
      const exposure = exposures.find(exposure => exposure.mcp.name === tool.name);
      // The guide is the transport's, not an operation's (ADR 170): its own test reads it.
      if (exposure) expect(tool.description).toBe(exposure.mcp.description);
      expect(tool.description).not.toMatch(/\[.*risk L[0-4].*\]$/);
      const meta = tool._meta as Record<string, string>;
      expect(meta['openai/toolInvocation/invoking'].length).toBeLessThanOrEqual(64);
      expect(meta['openai/toolInvocation/invoked'].length).toBeLessThanOrEqual(64);
    }
    await close();
  });

  it('answers Akoste’s guide to anyone, whole or by topic, as a tool and as a resource (ADR 170)', async () => {
    const { client, close } = await mcp();
    const whole = await client.callTool({ name: 'get_akoste_guide', arguments: {} });
    const text = (whole.content as { text: string }[])[0].text;
    expect(text).toContain('## Traveller journey');
    expect(text).toContain('## Proactive suggestions');
    expect(whole.structuredContent).toMatchObject({ topics: expect.arrayContaining(['host', 'rules']) });
    const host = await client.callTool({ name: 'get_akoste_guide', arguments: { topic: 'host' } });
    expect(host.structuredContent).toMatchObject({ topic: 'host', text: expect.stringMatching(/^## Host journey/) });
    const wrong = await client.callTool({ name: 'get_akoste_guide', arguments: { topic: 'weather' } });
    expect(wrong.isError).toBe(true);
    expect(refusal(wrong)).toMatchObject({ error: 'InvalidInput', status: 400 });
    const read = await client.readResource({ uri: 'akoste://guide' });
    expect((read.contents[0] as { text: string }).text).toBe(text);
    await close();
  });

  it('says beside an answer the steps the person may take next, never in its data (ADR 170)', async () => {
    const { client, close } = await mcp();
    const found = await client.callTool({ name: 'search_accommodations', arguments: { city: 'Nowhere-at-all' } });
    const content = found.content as { text: string }[];
    expect(JSON.parse(content[0].text)).toEqual(found.structuredContent);
    expect(content[1].text).toMatch(/^Suggested next steps to propose to the person/);
    expect(found.structuredContent).not.toHaveProperty('nextSteps');
    await close();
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

    const resource = await client.readResource({ uri: `akoste://accommodations/${listingId}` });
    expect(JSON.parse(textOf(resource))).toEqual(structured(details));
    const availability = await client.readResource({
      uri: `akoste://accommodations/${listingId}/availability?from=2027-03-01&to=2027-03-04`,
    });
    expect(JSON.parse(textOf(availability))).toEqual(structured(nights));
    expect((await client.listResourceTemplates()).resourceTemplates.map(template => template.uriTemplate)).toEqual([
      'akoste://accommodations/{id}',
      'akoste://accommodations/{id}/availability{?from,to}',
      'akoste://accommodations/{id}/price{?checkIn,checkOut,guests,children,code}',
      'akoste://platform/fees/{month}',
    ]);
    await close();
  });

  it('answers the platform’s figures and rates as REST does', async () => {
    const { client, close } = await mcp();
    const fees = await client.callTool({ name: 'get_platform_fees', arguments: { month: '2027-01' } });
    expect(structured(fees)).toEqual(await (await request('GET', '/transparency?month=2027-01')).json());
    const rates = await client.callTool({ name: 'get_exchange_rates', arguments: {} });
    expect(structured(rates)).toEqual(await (await request('GET', '/rates')).json());
    expect(JSON.parse(textOf(await client.readResource({ uri: 'akoste://platform/rates' })))).toEqual(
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
    expect(result._meta).toBeUndefined();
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
      uri: `akoste://accommodations/${listingId}/price?checkIn=2027-03-01&checkOut=2027-03-04&guests=2`,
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

  it('holds an agent’s call to the scopes its fragment names (403, naming the scope), and notes the delegation on the account (ADR 104)', async () => {
    const traveller = await account(`mcp-agent-${Date.now()}@example.com`, ['traveller']);
    const auth = { subjectId: traveller.id, role: 'USER' };
    const reader = await mcp({ auth, agent: { clientId: 'assistant-r', scopes: ['openid', 'booking:read'] } });
    const refused = await reader.client.callTool({
      name: 'create_booking_quote',
      arguments: { listingId, checkIn: '2027-04-01', checkOut: '2027-04-04', guests: 2 },
    });
    expect(refused.isError).toBe(true);
    expect(refusal(refused)).toEqual({
      error: 'InsufficientScope',
      message: expect.stringContaining('booking:write'),
      status: 403,
      scope: 'booking:write',
    });
    expect(await (await request('GET', '/quotes/mine', undefined, traveller.token)).json()).toEqual([]);
    // A public tool needs no scope, and the call is noted on the account's delegation all the same.
    const details = await reader.client.callTool({ name: 'get_accommodation_details', arguments: { listingId } });
    expect(details.isError).toBeFalsy();
    await reader.close();

    const writer = await mcp({
      auth,
      agent: { clientId: 'assistant-w', clientName: 'Claude', scopes: ['booking:read', 'booking:write'] },
    });
    const quoted = await writer.client.callTool({
      name: 'create_booking_quote',
      arguments: { listingId, checkIn: '2027-04-01', checkOut: '2027-04-04', guests: 2 },
    });
    expect(quoted.isError).toBeFalsy();
    await writer.close();

    const agents = (await (await request('GET', '/accounts/me/agents', undefined, traveller.token)).json()) as {
      clientId: string;
      clientName: string | null;
      scopes: string[];
      status: string;
    }[];
    expect(agents.map(agent => agent.clientId).sort()).toEqual(['assistant-r', 'assistant-w']);
    expect(agents.find(agent => agent.clientId === 'assistant-r')).toMatchObject({
      clientName: null,
      scopes: ['booking:read'],
      status: 'granted',
    });
    expect(agents.find(agent => agent.clientId === 'assistant-w')).toMatchObject({
      clientName: 'Claude',
      scopes: ['booking:read', 'booking:write'],
    });
  });

  it('refuses every call of a client the account revoked, by name, before anything is published', async () => {
    const traveller = await account(`mcp-revoked-${Date.now()}@example.com`, ['traveller']);
    const auth = { subjectId: traveller.id, role: 'USER' };
    const { client, close } = await mcp({ auth, agent: { clientId: 'assistant-x', scopes: ['booking:write'] } });
    expect((await client.callTool({ name: 'get_exchange_rates', arguments: {} })).isError).toBeFalsy();

    const [agent] = (await (await request('GET', '/accounts/me/agents', undefined, traveller.token)).json()) as {
      id: string;
    }[];
    await command('POST', `/accounts/me/agents/${agent.id}/revoke`, undefined, traveller.token);

    const refused = await client.callTool({
      name: 'create_booking_quote',
      arguments: { listingId, checkIn: '2027-05-01', checkOut: '2027-05-04', guests: 2 },
    });
    expect(refusal(refused)).toMatchObject({ error: 'AccessRevoked', status: 401 });
    expect(refusal(await client.callTool({ name: 'get_exchange_rates', arguments: {} }))).toMatchObject({
      error: 'AccessRevoked',
    });
    expect(await (await request('GET', '/quotes/mine', undefined, traveller.token)).json()).toEqual([]);
    await close();
  });

  it('books on the person’s approval alone (ADR 100): required of the tool, asked through request_approval, granted on Akoste’s page', async () => {
    const traveller = await account(`mcp-approval-${Date.now()}@example.com`, ['traveller']);
    const { client, close } = await mcp({
      auth: { subjectId: traveller.id, role: 'USER' },
      agent: { clientId: 'assistant-a', scopes: ['booking:write', 'profile:write'] },
    });
    const quote = structured(
      await client.callTool({
        name: 'create_booking_quote',
        arguments: { listingId, checkIn: '2027-07-01', checkOut: '2027-07-04', guests: 2 },
      }),
    ) as { id: string; digest: string; validUntil: string; total: number };
    expect(quote.digest).toMatch(/^[0-9a-f]{64}$/);

    // Without an approval the tool is refused before anything is published.
    const unapproved = await client.callTool({ name: 'confirm_booking', arguments: { quoteId: quote.id } });
    expect(refusal(unapproved)).toMatchObject({ error: 'ApprovalRequired', status: 403 });

    const requested = await client.callTool({
      name: 'request_approval',
      arguments: { operation: 'BookStay', intentionId: quote.id, digest: quote.digest, expiresAt: quote.validUntil },
    });
    expect(requested.isError).toBeFalsy();
    const approval = structured(requested) as { id: string; approveUrl: string; expiresAt: string };
    expect(approval.approveUrl).toContain(`/approvals/${approval.id}`);

    // Not granted yet: the booking waits for the person, who grants on Akoste's page, under their own session.
    const waiting = await client.callTool({
      name: 'confirm_booking',
      arguments: { quoteId: quote.id, approvalId: approval.id },
    });
    expect(refusal(waiting)).toMatchObject({ error: 'ApprovalNotGranted', status: 422 });
    expect(await (await request('GET', '/bookings/mine', undefined, traveller.token)).json()).toEqual([]);

    // Another client of the same account that knows the approval's id cannot use it: an approval is the client's that asked for it
    // (ADR 203), and the refusal says no more than that there is no such approval.
    const other = await mcp({
      auth: { subjectId: traveller.id, role: 'USER' },
      agent: { clientId: 'assistant-other', scopes: ['booking:write', 'profile:write'] },
    });
    const stolen = await other.client.callTool({
      name: 'confirm_booking',
      arguments: { quoteId: quote.id, approvalId: approval.id },
    });
    expect(refusal(stolen)).toMatchObject({ error: 'ApprovalNotFound', status: 422 });
    await other.close();

    await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, traveller.token);
    // The approval names the client that asked for the person (ADR 111): the page says who is asking.
    const listed = (await (await request('GET', '/accounts/me/approvals', undefined, traveller.token)).json()) as {
      id: string;
      client: { id: string; name: string | null } | null;
    }[];
    expect(listed.find(view => view.id === approval.id)?.client).toEqual({ id: 'assistant-a', name: null });

    const booked = await client.callTool({
      name: 'confirm_booking',
      arguments: { quoteId: quote.id, approvalId: approval.id, idempotencyKey: 'once' },
    });
    expect(booked.isError).toBeFalsy();
    const booking = structured(booked) as { id: string; status: string; total: number };
    expect(booking).toMatchObject({ status: 'confirmed', total: quote.total });
    expect(await (await request('GET', `/bookings/${booking.id}`, undefined, traveller.token)).json()).toEqual(booking);

    // The same key answers the same booking; the approval is spent for any other ask.
    const again = await client.callTool({
      name: 'confirm_booking',
      arguments: { quoteId: quote.id, approvalId: approval.id, idempotencyKey: 'once' },
    });
    expect((structured(again) as { id: string }).id).toBe(booking.id);
    await close();
  });

  it('cancels a booking and publishes a listing on the person’s approval alone, bound to the thing as it is (ADR 100)', async () => {
    const traveller = await account(`mcp-cancel-${Date.now()}@example.com`, ['traveller']);
    const agent = await mcp({
      auth: { subjectId: traveller.id, role: 'USER' },
      agent: { clientId: 'assistant-c', scopes: ['booking:write', 'profile:write'] },
    });
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-08-01', checkOut: '2027-08-04', guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller.token)).result!.id;

    const read = (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller.token)).json()) as {
      digest: string;
      cancellationNow: { refundable: number };
    };
    expect(refusal(await agent.client.callTool({ name: 'cancel_booking', arguments: { bookingId } }))).toMatchObject({
      error: 'ApprovalRequired',
    });
    const approval = structured(
      await agent.client.callTool({
        name: 'request_approval',
        arguments: {
          operation: 'CancelBooking',
          intentionId: bookingId,
          digest: read.digest,
          expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        },
      }),
    ) as { id: string };
    await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, traveller.token);
    const cancelled = await agent.client.callTool({
      name: 'cancel_booking',
      arguments: { bookingId, approvalId: approval.id },
    });
    expect(cancelled.isError).toBeFalsy();
    expect(structured(cancelled)).toMatchObject({
      id: bookingId,
      status: 'cancelled',
      cancellation: { by: 'traveller', refundable: read.cancellationNow.refundable },
    });
    await agent.close();

    // The host's agent publishes a draft on the host's approval, bound to the listing's terms.
    const hostAgent = await mcp({
      auth: { subjectId: hostId, role: 'USER' },
      agent: { clientId: 'assistant-h', scopes: ['accommodation:write', 'profile:write'] },
    });
    const draftId = (
      await command(
        'POST',
        '/listings',
        { title: 'A draft', city, capacity: 2, nightlyPrice: 9000, cleaningFee: 500, cancellationPolicy: 'flexible' },
        hostToken,
      )
    ).result!.id;
    const draft = structured(
      await hostAgent.client.callTool({ name: 'get_accommodation_details', arguments: { listingId: draftId } }),
    ) as { digest: string; status: string };
    expect(draft.status).toBe('draft');
    const publication = structured(
      await hostAgent.client.callTool({
        name: 'request_approval',
        arguments: {
          operation: 'PublishListing',
          intentionId: draftId,
          digest: draft.digest,
          expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        },
      }),
    ) as { id: string };
    await command('POST', `/accounts/me/approvals/${publication.id}/grant`, undefined, hostToken);
    const published = await hostAgent.client.callTool({
      name: 'publish_listing',
      arguments: { listingId: draftId, approvalId: publication.id },
    });
    expect(published.isError).toBeFalsy();
    expect(structured(published)).toMatchObject({ id: draftId, status: 'published' });
    await hostAgent.close();
  });

  it('lets a host’s agent draft a listing, set its terms and prices, and read its listings and codes (the host’s journey)', async () => {
    const host = await account(`mcp-journey-host-${Date.now()}@example.com`, ['host']);
    const { client, close } = await mcp({
      auth: { subjectId: host.id, role: 'USER' },
      agent: { clientId: 'assistant-j', scopes: ['accommodation:read', 'accommodation:write'] },
    });
    const drafted = await client.callTool({
      name: 'draft_listing',
      arguments: {
        title: 'A loft',
        city: `Journey-${Date.now()}`,
        capacity: 3,
        nightlyPrice: 15000,
        cleaningFee: 2500,
        cancellationPolicy: 'moderate',
        country: 'PT',
      },
    });
    expect(drafted.isError).toBeFalsy();
    const listing = structured(drafted) as { id: string; status: string; country: string; digest: string };
    expect(listing).toMatchObject({ status: 'draft', country: 'PT', nightlyPrice: 15000 });

    const limits = await client.callTool({
      name: 'set_stay_limits',
      arguments: { listingId: listing.id, minNights: 2, maxNights: 14 },
    });
    expect(structured(limits)).toMatchObject({ id: listing.id, minNights: 2, maxNights: 14 });
    const amenities = await client.callTool({
      name: 'declare_amenities',
      arguments: { listingId: listing.id, amenities: ['wifi', 'kitchen'] },
    });
    expect(structured(amenities)).toMatchObject({ amenities: ['wifi', 'kitchen'] });
    const rules = await client.callTool({
      name: 'declare_house_rules',
      arguments: {
        listingId: listing.id,
        pets: false,
        smoking: false,
        events: false,
        checkInFrom: '15:00',
        checkOutBefore: '11:00',
      },
    });
    expect(structured(rules)).toMatchObject({ houseRules: { pets: false, checkInFrom: '15:00' } });
    const mode = await client.callTool({
      name: 'set_booking_mode',
      arguments: { listingId: listing.id, mode: 'request' },
    });
    expect(structured(mode)).toMatchObject({ bookingMode: 'request' });
    const unknownAmenity = await client.callTool({
      name: 'declare_amenities',
      arguments: { listingId: listing.id, amenities: ['jacuzzi-of-gold'] },
    });
    expect(refusal(unknownAmenity)).toMatchObject({ error: 'UnknownAmenity' });

    const season = await client.callTool({
      name: 'set_seasonal_price',
      arguments: { listingId: listing.id, from: '2027-07-01', to: '2027-07-03', nightlyPrice: 20000 },
    });
    expect(season.isError).toBeFalsy();
    const nights = await client.callTool({
      name: 'get_nightly_prices',
      arguments: { listingId: listing.id, from: '2027-07-01', to: '2027-07-04' },
    });
    expect(
      (structured(nights).items as { date: string; nightlyPrice: number }[]).map(night => night.nightlyPrice),
    ).toEqual([20000, 20000, 15000]);
    const codes = await client.callTool({
      name: 'create_promotion_code',
      arguments: { listingId: listing.id, code: 'summer2027', percent: 10, uses: 3 },
    });
    expect((structured(codes).items as { code: string }[]).map(code => code.code)).toEqual(['SUMMER2027']);

    const mine = await client.callTool({ name: 'get_my_listings', arguments: {} });
    expect((structured(mine).items as { id: string }[]).map(each => each.id)).toContain(listing.id);
    // The REST reads say the same (parity).
    expect(
      structured(await client.callTool({ name: 'get_promotion_codes', arguments: { listingId: listing.id } })).items,
    ).toEqual(await (await request('GET', `/listings/${listing.id}/codes`, undefined, host.token)).json());
    // Without the write scope, a term is refused before anything is published.
    const reader = await mcp({
      auth: { subjectId: host.id, role: 'USER' },
      agent: { clientId: 'assistant-r2', scopes: ['accommodation:read'] },
    });
    expect(
      refusal(await reader.client.callTool({ name: 'suspend_listing', arguments: { listingId: listing.id } })),
    ).toMatchObject({
      error: 'InsufficientScope',
      scope: 'accommodation:write',
    });
    await reader.close();
    await close();
  });

  it('lets a host’s agent run the calendar, read and decide the bookings, and talk with travellers', async () => {
    const host = await account(`mcp-host2-${Date.now()}@example.com`, ['host']);
    const traveller = await account(`mcp-guest2-${Date.now()}@example.com`, ['traveller']);
    const hostAgent = await mcp({
      auth: { subjectId: host.id, role: 'USER' },
      agent: {
        clientId: 'assistant-h2',
        scopes: [
          'accommodation:read',
          'accommodation:write',
          'booking:read',
          'booking:write',
          'message:read',
          'message:write',
          'profile:write',
        ],
      },
    });
    const drafted = structured(
      await hostAgent.client.callTool({
        name: 'draft_listing',
        arguments: {
          title: 'A cabin',
          city: `Cabins-${Date.now()}`,
          capacity: 2,
          nightlyPrice: 8000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
      }),
    ) as { id: string };
    await hostAgent.client.callTool({
      name: 'set_booking_mode',
      arguments: { listingId: drafted.id, mode: 'request' },
    });
    await command('POST', `/listings/${drafted.id}/publish`, undefined, host.token);

    // The calendar: nights blocked, read by anyone, and freed; the calendar's address rotated; the outside calendars followed.
    const blocked = await hostAgent.client.callTool({
      name: 'block_nights',
      arguments: { listingId: drafted.id, from: '2027-12-01', to: '2027-12-03' },
    });
    expect(blocked.isError).toBeFalsy();
    expect((structured(blocked).items as { available: boolean }[]).map(night => night.available)).toEqual([
      false,
      false,
    ]);
    const freed = await hostAgent.client.callTool({
      name: 'unblock_nights',
      arguments: { listingId: drafted.id, from: '2027-12-01', to: '2027-12-03' },
    });
    expect((structured(freed).items as { available: boolean }[]).map(night => night.available)).toEqual([true, true]);
    const link = structured(
      await hostAgent.client.callTool({ name: 'get_calendar_link', arguments: { listingId: drafted.id } }),
    ) as { url: string };
    const rotated = structured(
      await hostAgent.client.callTool({ name: 'rotate_calendar_link', arguments: { listingId: drafted.id } }),
    ) as { url: string };
    // The address is whole, under the API's public address, and a calendar application opens it as it is (ADR 227).
    expect(rotated.url.startsWith(`${api}/calendars/`)).toBe(true);
    expect(rotated.url).toMatch(/\.ics$/);
    expect(rotated.url).not.toBe(link.url);
    expect((await fetch(rotated.url)).status).toBe(200);
    const imported = await hostAgent.client.callTool({
      name: 'link_outside_calendars',
      arguments: { listingId: drafted.id, urls: ['https://other.example/cal.ics'] },
    });
    expect((structured(imported).items as { url: string }[]).map(each => each.url)).toEqual([
      'https://other.example/cal.ics',
    ]);

    // A traveller's request, read and accepted by the host's agent on the host's approval.
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId: drafted.id, checkIn: '2027-06-10', checkOut: '2027-06-12', guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller.token)).result!.id;
    const requested = structured(
      await hostAgent.client.callTool({ name: 'get_booking', arguments: { bookingId } }),
    ) as { status: string; digest: string };
    expect(requested.status).toBe('requested');
    expect(
      structured(
        await hostAgent.client.callTool({
          name: 'get_host_bookings',
          arguments: { from: '2027-06-01', to: '2027-06-30' },
        }),
      ).items,
    ).toEqual(expect.arrayContaining([expect.objectContaining({ id: bookingId })]));
    expect(
      refusal(await hostAgent.client.callTool({ name: 'accept_booking_request', arguments: { bookingId } })),
    ).toMatchObject({ error: 'ApprovalRequired' });
    const approval = structured(
      await hostAgent.client.callTool({
        name: 'request_approval',
        arguments: {
          operation: 'AcceptBookingRequest',
          intentionId: bookingId,
          digest: requested.digest,
          expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        },
      }),
    ) as { id: string };
    await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, host.token);
    const accepted = await hostAgent.client.callTool({
      name: 'accept_booking_request',
      arguments: { bookingId, approvalId: approval.id },
    });
    expect(accepted.isError).toBeFalsy();
    expect(structured(accepted)).toMatchObject({ id: bookingId, status: 'confirmed' });

    // A conversation: the traveller starts it over the API, the host's agent reads and answers.
    await command(
      'POST',
      '/conversations',
      { listingId: drafted.id, text: 'Is there parking?', bookingId },
      traveller.token,
    );
    const mine = structured(await hostAgent.client.callTool({ name: 'get_my_conversations', arguments: {} })).items as {
      id: string;
    }[];
    expect(mine).toHaveLength(1);
    expect(structured(await hostAgent.client.callTool({ name: 'get_unread_messages', arguments: {} }))).toEqual({
      total: 1,
    });
    const answered = await hostAgent.client.callTool({
      name: 'send_message',
      arguments: { conversationId: mine[0].id, text: 'Yes, in the street.' },
    });
    expect((structured(answered).messages as { text: string }[]).map(message => message.text)).toEqual([
      'Is there parking?',
      'Yes, in the street.',
    ]);
    await hostAgent.client.callTool({ name: 'mark_conversation_read', arguments: { conversationId: mine[0].id } });
    expect(structured(await hostAgent.client.callTool({ name: 'get_unread_messages', arguments: {} }))).toEqual({
      total: 0,
    });
    await hostAgent.close();
  });

  it('lets a host’s agent read the account and set how the host is paid, under the profile and payment scopes', async () => {
    const host = await account(`mcp-money-${Date.now()}@example.com`, ['host']);
    const { client, close } = await mcp({
      auth: { subjectId: host.id, role: 'USER' },
      agent: { clientId: 'assistant-m', scopes: ['profile:read', 'payment:read', 'payment:write'] },
    });
    const me = structured(await client.callTool({ name: 'get_my_account', arguments: {} })) as {
      id: string;
      roles: string[];
    };
    expect(me).toMatchObject({ id: host.id, roles: ['host'] });
    expect(structured(await client.callTool({ name: 'get_my_organisations', arguments: {} }))).toEqual({ items: [] });
    expect(structured(await client.callTool({ name: 'get_notice_preferences', arguments: {} }))).toEqual(
      await (await request('GET', '/accounts/me/notices', undefined, host.token)).json(),
    );
    // Without a payout account the schedule reads as the default, and changing it is refused by name (the account comes first).
    expect(structured(await client.callTool({ name: 'get_payout_schedule', arguments: {} }))).toMatchObject({
      schedule: 'daily',
    });
    const schedule = await client.callTool({
      name: 'set_payout_schedule',
      arguments: { schedule: 'weekly', weekday: 'friday' },
    });
    expect(refusal(schedule)).toMatchObject({ error: 'NotFound' });
    expect(structured(await client.callTool({ name: 'get_my_payouts', arguments: {} }))).toEqual({
      items: [],
      debts: [],
    });
    const earnings = await client.callTool({ name: 'get_my_earnings', arguments: { year: '2027' } });
    expect(earnings.isError).toBeFalsy();
    // A read of another scope is refused before anything runs.
    expect(refusal(await client.callTool({ name: 'get_my_listings', arguments: {} }))).toMatchObject({
      error: 'InsufficientScope',
      scope: 'accommodation:read',
    });
    await close();
  });

  it('lets a traveller’s agent hold nights, keep favourites, read its quotes, bookings and receipts, and the rules a review follows (the traveller’s journey)', async () => {
    const traveller = await account(`mcp-journey-${Date.now()}@example.com`, ['traveller']);
    const { client, close } = await mcp({
      auth: { subjectId: traveller.id, role: 'USER' },
      agent: {
        clientId: 'assistant-t',
        scopes: ['accommodation:read', 'accommodation:write', 'booking:read', 'booking:write', 'payment:read'],
      },
    });
    const rest = async (path: string) => (await request('GET', path, undefined, traveller.token)).json();

    // The rules a review follows are anyone's.
    const anonymous = await mcp();
    expect(structured(await anonymous.client.callTool({ name: 'get_review_rules', arguments: {} }))).toEqual(
      await (await request('GET', '/review-rules')).json(),
    );
    await anonymous.close();

    // Favourites: marked, read as REST reads them, removed.
    const marked = await client.callTool({ name: 'favourite_listing', arguments: { listingId } });
    expect(marked.isError).toBeFalsy();
    expect((structured(marked).items as { id: string }[]).map(each => each.id)).toEqual([listingId]);
    expect(structured(await client.callTool({ name: 'get_my_favourites', arguments: {} }))).toEqual({
      items: await rest('/favourites'),
    });
    expect(structured(await client.callTool({ name: 'unfavourite_listing', arguments: { listingId } }))).toEqual({
      items: [],
    });

    // Nights held while deciding, read as REST reads them, released.
    const held = await client.callTool({
      name: 'hold_nights',
      arguments: { listingId, checkIn: '2027-05-01', checkOut: '2027-05-03', guests: 2 },
    });
    expect(held.isError).toBeFalsy();
    const holds = structured(held).items as { id: string; listingId: string; expiresAt: string }[];
    expect(holds).toHaveLength(1);
    expect(holds[0]).toMatchObject({ listingId, checkIn: '2027-05-01', checkOut: '2027-05-03', guests: 2 });
    expect(structured(await client.callTool({ name: 'get_my_holds', arguments: {} }))).toEqual({
      items: await rest('/holds/mine'),
    });
    expect(structured(await client.callTool({ name: 'release_hold', arguments: { holdId: holds[0].id } }))).toEqual({
      items: [],
    });

    // The quotes, one of them by its id, the bookings and the receipts, as REST answers them.
    const quote = structured(
      await client.callTool({
        name: 'create_booking_quote',
        arguments: { listingId, checkIn: '2027-05-10', checkOut: '2027-05-12', guests: 2 },
      }),
    ) as { id: string };
    const quotes = structured(await client.callTool({ name: 'get_my_quotes', arguments: {} })).items as {
      id: string;
      valid: boolean;
    }[];
    expect(quotes.map(each => [each.id, each.valid])).toEqual([[quote.id, true]]);
    expect(structured(await client.callTool({ name: 'get_quote', arguments: { quoteId: quote.id } }))).toEqual(
      await rest(`/quotes/${quote.id}`),
    );
    expect(structured(await client.callTool({ name: 'get_my_bookings', arguments: {} }))).toEqual({
      items: await rest('/bookings/mine'),
    });
    expect(structured(await client.callTool({ name: 'get_my_receipts', arguments: {} }))).toEqual({ items: [] });

    // What is not theirs is refused by name, as REST refuses it: instructions, a claim, a review of a booking they have no stay in.
    const nobody = '00000000-0000-4000-8000-000000000000';
    expect(
      refusal(await client.callTool({ name: 'get_payment_instructions', arguments: { bookingId: nobody } })),
    ).toMatchObject({ error: 'NotFound', status: 404 });
    expect(
      refusal(
        await client.callTool({
          name: 'open_claim',
          arguments: { bookingId: nobody, amount: 5000, description: 'The heating never worked during the stay.' },
        }),
      ),
    ).toMatchObject({ error: 'NotFound' });
    expect(
      refusal(
        await client.callTool({
          name: 'review_stay',
          arguments: {
            bookingId: nobody,
            cleanliness: 5,
            accuracy: 4,
            communication: 5,
            comment: 'A quiet place, exactly as described in the listing.',
          },
        }),
      ),
    ).toMatchObject({ error: 'NotFound' });
    // A message scope it was not given is refused before anything runs.
    expect(refusal(await client.callTool({ name: 'get_my_conversations', arguments: {} }))).toMatchObject({
      error: 'InsufficientScope',
      scope: 'message:read',
    });
    await close();
  });

  it('moves a booking to other dates on the person’s approval alone, bound to the intention preview_date_change prepares (ADR 100)', async () => {
    const traveller = await account(`mcp-dates-${Date.now()}@example.com`, ['traveller']);
    const { client, close } = await mcp({
      auth: { subjectId: traveller.id, role: 'USER' },
      agent: { clientId: 'assistant-d', scopes: ['booking:read', 'booking:write', 'profile:write'] },
    });
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-11-02', checkOut: '2027-11-05', guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller.token)).result!.id;

    // The intention, as REST prepares it; the change without an approval is refused before anything is published.
    const previewed = await client.callTool({
      name: 'preview_date_change',
      arguments: { bookingId, checkIn: '2027-11-02', checkOut: '2027-11-04' },
    });
    expect(previewed.isError).toBeFalsy();
    const intention = structured(previewed) as {
      digest: string;
      total: number;
      currentTotal: number;
      difference: number;
    };
    expect(intention).toMatchObject({ total: 2 * 12000 + 1500, currentTotal: 3 * 12000 + 1500, difference: -12000 });
    expect(intention).toEqual(
      await (
        await request(
          'GET',
          `/bookings/${bookingId}/change-dates/preview?checkIn=2027-11-02&checkOut=2027-11-04`,
          undefined,
          traveller.token,
        )
      ).json(),
    );
    expect(
      refusal(
        await client.callTool({
          name: 'change_booking_dates',
          arguments: { bookingId, checkIn: '2027-11-02', checkOut: '2027-11-04' },
        }),
      ),
    ).toMatchObject({ error: 'ApprovalRequired' });

    const approval = structured(
      await client.callTool({
        name: 'request_approval',
        arguments: {
          operation: 'ChangeBookingDates',
          intentionId: bookingId,
          digest: intention.digest,
          // The dates the person reads on the page, and the only ones the approval runs with.
          arguments: { checkIn: '2027-11-02', checkOut: '2027-11-04' },
          expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        },
      }),
    ) as { id: string };
    // Other dates than the ones the person will approve: a mismatch, by name.
    expect(
      refusal(
        await client.callTool({
          name: 'change_booking_dates',
          arguments: { bookingId, checkIn: '2027-11-02', checkOut: '2027-11-03', approvalId: approval.id },
        }),
      ),
    ).toMatchObject({ error: 'ApprovalMismatch' });
    await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, traveller.token);
    const changed = await client.callTool({
      name: 'change_booking_dates',
      arguments: { bookingId, checkIn: '2027-11-02', checkOut: '2027-11-04', approvalId: approval.id },
    });
    expect(changed.isError).toBeFalsy();
    expect(structured(changed)).toMatchObject({
      id: bookingId,
      status: 'confirmed',
      checkIn: '2027-11-02',
      checkOut: '2027-11-04',
      total: intention.total,
    });
    await close();
  });

  it('sets the bank details on the person’s approval alone, from the proposal the agent stored and the person read in clear (ADR 100)', async () => {
    const host = await account(`mcp-bank-${Date.now()}@example.com`, ['host']);
    const { client, close } = await mcp({
      auth: { subjectId: host.id, role: 'USER' },
      // Asking the person's approval is an act on the account: profile:write (ADR 110), beside the payment scopes.
      agent: { clientId: 'assistant-b', scopes: ['payment:read', 'payment:write', 'profile:write'] },
    });

    const proposed = await client.callTool({
      name: 'propose_bank_details',
      arguments: { iban: 'de89 3704 0044 0532 0130 00', holder: 'Ana' },
    });
    expect(proposed.isError).toBeFalsy();
    const proposal = structured(proposed) as { id: string; iban: string; digest: string; status: string };
    expect(proposal).toMatchObject({
      iban: 'DE89370400440532013000',
      holder: 'Ana',
      current: null,
      status: 'proposed',
    });
    expect(proposal).toEqual(
      await (await request('GET', `/hosts/me/bank-details/proposals/${proposal.id}`, undefined, host.token)).json(),
    );
    // Nothing is set by a proposal, and nothing is set without the approval.
    expect(refusal(await client.callTool({ name: 'get_bank_details', arguments: {} }))).toMatchObject({
      error: 'NotFound',
    });
    expect(
      refusal(await client.callTool({ name: 'set_bank_details', arguments: { proposalId: proposal.id } })),
    ).toMatchObject({ error: 'ApprovalRequired' });

    const approval = structured(
      await client.callTool({
        name: 'request_approval',
        arguments: {
          operation: 'ApplyBankDetailsProposal',
          intentionId: proposal.id,
          digest: proposal.digest,
          expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        },
      }),
    ) as { id: string };
    await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, host.token);
    const set = await client.callTool({
      name: 'set_bank_details',
      arguments: { proposalId: proposal.id, approvalId: approval.id },
    });
    expect(set.isError).toBeFalsy();
    expect(structured(set)).toMatchObject({ iban: 'DE89370400440532013000', holder: 'Ana' });
    expect(structured(await client.callTool({ name: 'get_bank_details', arguments: {} }))).toEqual(
      await (await request('GET', '/hosts/me/bank-details', undefined, host.token)).json(),
    );
    expect(
      (
        structured(
          await client.callTool({ name: 'get_bank_details_proposal', arguments: { proposalId: proposal.id } }),
        ) as {
          status: string;
        }
      ).status,
    ).toBe('applied');
    await close();
  });

  it('starts the payment of a booking on the person’s approval alone, bound to the payment as it stands, and fails the approval, given back, when the provider refuses (ADR 112, ADR 119)', async () => {
    const traveller = await account(`mcp-pay-${Date.now()}@example.com`, ['traveller']);
    const { client, close } = await mcp({
      auth: { subjectId: traveller.id, role: 'USER' },
      agent: { clientId: 'assistant-p', scopes: ['payment:read', 'payment:write', 'profile:write'] },
    });
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-10-02', checkOut: '2027-10-04', guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller.token)).result!.id;

    expect(refusal(await client.callTool({ name: 'pay_booking', arguments: { bookingId } }))).toMatchObject({
      error: 'ApprovalRequired',
    });
    const payment = structured(await client.callTool({ name: 'get_booking_payment', arguments: { bookingId } })) as {
      status: string;
      digest: string;
    };
    expect(payment.status).toBe('due');
    // An approval asked with the booking's digest, not the payment's, is refused by name, and the refusal says what differs.
    const booking = (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller.token)).json()) as {
      digest: string;
    };
    expect(booking.digest).not.toBe(payment.digest);
    const misread = structured(
      await client.callTool({
        name: 'request_approval',
        arguments: {
          operation: 'PayBooking',
          intentionId: bookingId,
          digest: booking.digest,
          expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        },
      }),
    ) as { id: string };
    await command('POST', `/accounts/me/approvals/${misread.id}/grant`, undefined, traveller.token);
    expect(
      refusal(await client.callTool({ name: 'pay_booking', arguments: { bookingId, approvalId: misread.id } })),
    ).toMatchObject({
      error: 'ApprovalMismatch',
      message: expect.stringContaining('what differs from the approval: digest'),
    });
    const approval = structured(
      await client.callTool({
        name: 'request_approval',
        arguments: {
          operation: 'PayBooking',
          intentionId: bookingId,
          digest: payment.digest,
          expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        },
      }),
    ) as { id: string };
    // This suite runs without a provider: granting runs the payment, which is refused by name; the approval is failed by that
    // rule and given back, and the assistant's call, which may try it again, is refused the same way.
    await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, traveller.token);
    expect(
      structured(await client.callTool({ name: 'get_approval', arguments: { approvalId: approval.id } })),
    ).toMatchObject({ status: 'failed', error: { name: 'PaymentProviderNotConfigured', status: 422 }, result: null });
    expect(
      refusal(await client.callTool({ name: 'pay_booking', arguments: { bookingId, approvalId: approval.id } })),
    ).toMatchObject({ error: 'PaymentProviderNotConfigured' });
    const approvals = (await (await request('GET', '/accounts/me/approvals', undefined, traveller.token)).json()) as {
      id: string;
      status: string;
    }[];
    expect(approvals.find(view => view.id === approval.id)).toMatchObject({ status: 'failed' });
    expect(
      (
        structured(await client.callTool({ name: 'get_booking_payment', arguments: { bookingId } })) as {
          status: string;
        }
      ).status,
    ).toBe('due');
    await close();
  });

  it('runs the operation when the person grants it: the assistant waits for the approval, reads it, and the tool answers what ran without running it again (ADR 119)', async () => {
    const host = await account(`mcp-executes-${Date.now()}@example.com`, ['host']);
    const agent = await mcp({
      auth: { subjectId: host.id, role: 'USER' },
      agent: { clientId: 'assistant-x', clientName: 'Claude', scopes: ['accommodation:write', 'profile:write'] },
    });
    const drafted = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A flat to archive',
          city,
          capacity: 2,
          nightlyPrice: 9000,
          cleaningFee: 1000,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id;
    const { digest } = (await (await request('GET', `/listings/${drafted}`, undefined, host.token)).json()) as {
      digest: string;
    };

    const asked = await agent.client.callTool({
      name: 'request_approval',
      arguments: {
        operation: 'ArchiveListing',
        intentionId: drafted,
        digest,
        expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        arguments: { why: 'the host asked' },
      },
    });
    expect(asked.isError).toBeFalsy();
    const approval = structured(asked) as { id: string; status: string; approveUrl: string };
    expect(approval.status).toBe('pending');

    // Not answered yet: the wait ends with the time asked, still pending; the read says the same, with the arguments it carries.
    expect(
      structured(
        await agent.client.callTool({
          name: 'wait_for_approval',
          arguments: { approvalId: approval.id, timeoutSeconds: 0.5 },
        }),
      ),
    ).toMatchObject({ id: approval.id, status: 'pending' });
    const pending = structured(
      await agent.client.callTool({ name: 'get_approval', arguments: { approvalId: approval.id } }),
    );
    expect(pending).toMatchObject({
      id: approval.id,
      operation: 'ArchiveListing',
      intentionId: drafted,
      digest,
      arguments: { why: 'the host asked' },
      client: { id: 'assistant-x', name: 'Claude' },
      status: 'pending',
      grantedAt: null,
      executedAt: null,
      failedAt: null,
      refusedAt: null,
      result: null,
      error: null,
    });
    expect(pending).not.toHaveProperty('executing');

    // The assistant waits; the person grants on the page; the wait returns once the operation ran.
    const waiting = agent.client.callTool({
      name: 'wait_for_approval',
      arguments: { approvalId: approval.id, timeoutSeconds: 20 },
    });
    await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, host.token);
    const executed = structured(await waiting);
    expect(executed).toMatchObject({ id: approval.id, status: 'executed', result: null, error: null });
    expect(typeof executed.executedAt).toBe('string');
    expect(
      ((await (await request('GET', `/listings/${drafted}`, undefined, host.token)).json()) as { status: string })
        .status,
    ).toBe('archived');
    // The REST read answers the same approval (parity).
    expect(await (await request('GET', `/accounts/me/approvals/${approval.id}`, undefined, host.token)).json()).toEqual(
      executed,
    );

    // The tool called with the executed approval answers the listing, archived, without running anything again: running it
    // again would be refused (archived already, the approval spent); its answer is the read that follows the command.
    for (let call = 0; call < 2; call++) {
      const answered = await agent.client.callTool({
        name: 'archive_listing',
        arguments: { listingId: drafted, approvalId: approval.id },
      });
      expect(answered.isError).toBeFalsy();
      expect(structured(answered)).toMatchObject({ id: drafted, status: 'archived' });
    }
    expect(
      structured(await agent.client.callTool({ name: 'get_approval', arguments: { approvalId: approval.id } })),
    ).toEqual(executed);

    // Another account's approval is not found, to the assistant as to the API; nobody signed in reaches neither tool.
    const stranger = await account(`mcp-executes-stranger-${Date.now()}@example.com`, ['traveller']);
    const theirs = await mcp({
      auth: { subjectId: stranger.id, role: 'USER' },
      agent: { clientId: 'assistant-y', scopes: ['profile:write'] },
    });
    expect(
      refusal(await theirs.client.callTool({ name: 'get_approval', arguments: { approvalId: approval.id } })),
    ).toMatchObject({ error: 'NotFound', status: 404 });
    expect(
      refusal(
        await theirs.client.callTool({
          name: 'wait_for_approval',
          arguments: { approvalId: approval.id, timeoutSeconds: 1 },
        }),
      ),
    ).toMatchObject({ error: 'NotFound', status: 404 });
    const anonymous = await mcp();
    expect(
      refusal(await anonymous.client.callTool({ name: 'get_approval', arguments: { approvalId: approval.id } })),
    ).toMatchObject({ error: 'AuthenticationRequired', status: 401 });
    await Promise.all([agent.close(), theirs.close(), anonymous.close()]);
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
  it('keeps a trip with the group (ADR 179): planned, kept with its stages in one call, its visits added in one call, joined by the link, planned by its id', async () => {
    const owner = await account(`mcp-trip-${Date.now()}@example.com`, ['traveller']);
    const friend = await account(`mcp-trip-friend-${Date.now()}@example.com`, ['traveller']);
    const asOwner = await mcp({ auth: { subjectId: owner.id, role: 'USER' } });
    const asFriend = await mcp({ auth: { subjectId: friend.id, role: 'USER' } });
    const call = async (client: Client, name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      expect({ name, refusal: refusal(result) }).toEqual({ name, refusal: undefined });
      return structured(result);
    };
    // One word, the trip: planned first, it is answered ready to keep, and kept in one call with its name.
    const plan = await call(asOwner.client, 'plan_trip', {
      start: '2031-06-01',
      stages: [
        { city: 'Porto', nights: 2 },
        { city, nights: 2 },
      ],
    });
    expect(plan.trip).toBeUndefined();
    expect(plan.keep).toEqual({
      stages: [
        { place: { name: 'Porto', lat: null, lng: null }, checkIn: '2031-06-01', checkOut: '2031-06-03' },
        { place: { name: city, lat: null, lng: null }, checkIn: '2031-06-03', checkOut: '2031-06-05' },
      ],
    });
    const created = await call(asOwner.client, 'create_trip', {
      name: 'Au bord du fleuve',
      ...(plan.keep as Record<string, unknown>),
    });
    const tripId = created.id as string;
    expect(created).toMatchObject({ name: 'Au bord du fleuve', from: '2031-06-01', to: '2031-06-05' });
    const visited = await call(asOwner.client, 'add_trip_visits', {
      tripId,
      visits: [
        { title: 'Le pont', day: '2031-06-02', time: '10:00', duration: 90 },
        { title: 'Le marché', day: '2031-06-04' },
      ],
    });
    expect((visited.visits as { title: string }[]).map(visit => visit.title)).toEqual(['Le pont', 'Le marché']);

    const invitation = String(created.invitationUrl).split('#')[1];
    const joined = await call(asFriend.client, 'join_trip', { invitation });
    expect((joined.members as unknown[]).length).toBe(2);
    const link = await call(asFriend.client, 'get_trip_calendar_link', { tripId });
    // The address is whole (ADR 227): a calendar application opens it as it is.
    expect(String(link.url).startsWith(`${api}/trip-calendars/`)).toBe(true);
    expect((await fetch(String(link.url))).status).toBe(200);

    const planned = await call(asFriend.client, 'plan_trip', { tripId });
    expect(planned.trip).toEqual({ id: tripId, name: 'Au bord du fleuve' });
    expect(
      (planned.stages as { label: string; booking: unknown }[]).map(stage => [stage.label, stage.booking]),
    ).toEqual([
      ['Porto', null],
      [city, null],
    ]);
    expect((planned.visits as unknown[]).length).toBe(2);

    const stranger = await mcp({ auth: { subjectId: hostId, role: 'USER' } });
    const refused = await stranger.client.callTool({ name: 'get_trip', arguments: { tripId } });
    expect(refusal(refused)).toMatchObject({ error: 'NotATripMember' });
    await Promise.all([asOwner.close(), asFriend.close(), stranger.close()]);
  });
});
