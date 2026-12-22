import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { refusalOf } from './AkosteMcpServer';
import { JOURNEY_EXPOSURE_DIR } from './journeyOperations';
import { loadExposures } from './exposure';

/**
 * The journey tools over MCP (ADR 195), behind the JOURNEYS switch (ADR 196): with it on, they are listed beside every other tool,
 * under booking:read to read and booking:write to change; an assistant starts a journey, chooses a listing and notes its quote in one
 * conversation, and in a new one reads get_my_journeys and finds the place they talked about with its next step, the approval of the
 * booking under the journey's key. With it off, none is listed, and the catalogue is the published one. The authorization server is
 * stood in for: `delegated:<subject>:<email>:<client>:<scopes>`.
 */
const ISSUER = 'https://tenant.example.auth0.com/';
const RESOURCE = 'https://api.akoste.example/mcp';
const JOURNEY_TOOLS = [
  'start_booking_journey',
  'change_journey_constraints',
  'choose_journey_listing',
  'note_journey_quote',
  'abandon_journey',
  'get_journey',
  'get_my_journeys',
];

const authorizationServer = {
  async verify(token: string) {
    const [kind, subject, email, client, ...scopes] = token.split(':');
    if (kind !== 'delegated' || !subject) return null;
    return {
      issuer: ISSUER,
      subject,
      email: email || null,
      emailVerified: true,
      clientId: client || 'assistant-1',
      scopes: (scopes.length ? scopes.join(':') : 'booking:read').split(',').filter(Boolean),
      expiresAt: new Date(Date.now() + 3600_000),
      tokenId: null,
    };
  },
};

const codes: string[] = [];
const options = {
  emailVerificationCodes: { propose: () => codes.shift() ?? '000000' },
  delegatedTokens: authorizationServer,
  authorizationServerDomain: 'tenant.example.auth0.com',
  mcpResource: RESOURCE,
};

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ ...options, journeys: true });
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
  codes.push('424242');
  await command('POST', '/accounts/me/email/verify-request', {}, token);
  await command('POST', '/accounts/me/email/verify', { code: '424242' }, token);
  return { token, id: me.id };
}

/** An MCP client over an application's endpoint, with the headers a request carries: one conversation. */
async function connect(
  on: FastifyApplication,
  headers: Record<string, string> = {},
): Promise<{ client: Client; close(): Promise<void> }> {
  const transport = new StreamableHTTPClientTransport(new URL(`${on.address}/mcp`), { requestInit: { headers } });
  const client = new Client({ name: 'akoste-journeys-suite', version: 'test' });
  await client.connect(transport);
  return { client, close: () => client.close() };
}

const structured = <T>(result: unknown) => (result as { structuredContent?: unknown }).structuredContent as T;
const texts = (result: unknown) =>
  ((result as { content?: { type: string; text?: string }[] }).content ?? []).map(each => each.text ?? '');

type Journey = {
  id: string;
  phase: string;
  listing: { id: string; title: string | null } | null;
  quote: { id: string; current: boolean } | null;
  bookingKey: string;
  nextSteps: { kind: string; operation: string | null; arguments: Record<string, unknown> | null }[];
};

describe('the journey tools, the switch on', () => {
  it('lists them beside every other tool, each under the scope of what it leads to', async () => {
    const { client, close } = await connect(app);
    const tools = (await client.listTools()).tools;
    const names = tools.map(tool => tool.name);
    for (const name of JOURNEY_TOOLS) expect(names).toContain(name);
    for (const exposure of loadExposures(process.cwd())) expect(names).toContain(exposure.mcp.name);
    const scopes = (name: string) =>
      (tools.find(tool => tool.name === name)!._meta as { securitySchemes: { scopes: string[] }[] }).securitySchemes[0]
        .scopes;
    expect(scopes('get_my_journeys')).toEqual(['booking:read']);
    expect(scopes('get_journey')).toEqual(['booking:read']);
    expect(scopes('note_journey_quote')).toEqual(['booking:write']);
    await close();
  });

  it('keeps a goal from one conversation to the next: the place talked about, and the approval to ask next', async () => {
    const stamp = Date.now();
    const host = await account(`journeys-mcp-host-${stamp}@example.com`, ['host']);
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A cabin in the pines',
          city: `Pineville-${stamp}`,
          capacity: 4,
          nightlyPrice: 9000,
          cleaningFee: 1000,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);

    const email = `journeys-mcp-traveller-${stamp}@example.com`;
    await account(email, ['traveller']);
    const token = `delegated:auth0|journeys-${stamp}:${email}:assistant-j:booking:read,booking:write`;

    // The first conversation: the goal stated, a place chosen, a quote given and noted.
    const first = await connect(app, { authorization: `Bearer ${token}` });
    const started = await first.client.callTool({
      name: 'start_booking_journey',
      arguments: {
        place: { label: `Pineville-${stamp}` },
        dates: { checkIn: '2027-10-01', checkOut: '2027-10-04' },
        party: { adults: 2 },
      },
    });
    expect(started.isError).toBeFalsy();
    const journey = structured<Journey>(started);
    expect(journey).toMatchObject({ phase: 'choosing', nextSteps: [{ operation: 'SearchListings' }] });
    expect(texts(started).join('\n')).toContain('search_accommodations');

    const chosen = await first.client.callTool({
      name: 'choose_journey_listing',
      arguments: { journeyId: journey.id, listingId },
    });
    expect(structured<Journey>(chosen)).toMatchObject({
      phase: 'quoting',
      listing: { id: listingId, title: 'A cabin in the pines' },
      nextSteps: [{ operation: 'QuoteStay', arguments: { listingId, guests: 2 } }],
    });
    const quoted = await first.client.callTool({
      name: 'create_booking_quote',
      arguments: { listingId, checkIn: '2027-10-01', checkOut: '2027-10-04', guests: 2 },
    });
    const quoteId = structured<{ id: string }>(quoted).id;
    const noted = await first.client.callTool({
      name: 'note_journey_quote',
      arguments: { journeyId: journey.id, quoteId },
    });
    expect(structured<Journey>(noted)).toMatchObject({ phase: 'approving', quote: { id: quoteId, current: true } });

    const refused = await first.client.callTool({
      name: 'choose_journey_listing',
      arguments: { journeyId: journey.id, listingId: 'no-such-listing' },
    });
    expect(refusalOf(refused as { isError?: boolean; content?: unknown[] })).toMatchObject({
      error: 'JourneyListingNotFound',
    });
    await first.close();

    // Days later, a new conversation: "book the place we talked about".
    const second = await connect(app, { authorization: `Bearer ${token}` });
    const mine = await second.client.callTool({ name: 'get_my_journeys', arguments: {} });
    const [kept] = structured<{ items: Journey[] }>(mine).items;
    expect(kept).toMatchObject({
      id: journey.id,
      phase: 'approving',
      listing: { id: listingId },
      bookingKey: `journey:${journey.id}:1`,
      nextSteps: [
        {
          kind: 'call',
          operation: 'RequestApproval',
          arguments: {
            operation: 'BookStay',
            intentionId: quoteId,
            arguments: { idempotencyKey: `journey:${journey.id}:1` },
          },
        },
      ],
    });
    expect(texts(mine).join('\n')).toContain('request_approval');
    const read = await second.client.callTool({ name: 'get_journey', arguments: { journeyId: journey.id } });
    expect(structured<Journey>(read)).toEqual(kept);
    await second.close();
  });
});

describe('the journey tools, the switch off', () => {
  it('lists none of them, and every tool of the published catalogue', async () => {
    const off = await createApplication({ ...options, journeys: false });
    await off.start(0);
    try {
      const { client, close } = await connect(off);
      const names = (await client.listTools()).tools.map(tool => tool.name);
      for (const name of JOURNEY_TOOLS) expect(names).not.toContain(name);
      for (const exposure of loadExposures(process.cwd())) expect(names).toContain(exposure.mcp.name);
      expect(
        loadExposures(process.cwd(), JOURNEY_EXPOSURE_DIR)
          .map(exposure => exposure.mcp.name)
          .sort(),
      ).toEqual([...JOURNEY_TOOLS].sort());
      await close();
    } finally {
      await off.stop();
    }
  });
});
