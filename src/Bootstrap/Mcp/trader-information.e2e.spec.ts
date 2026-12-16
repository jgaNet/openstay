import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { loadExposures } from './exposure';
import { operations } from './operations';
import { AkosteMcpServer, refusalOf, type McpSession } from './AkosteMcpServer';

/**
 * A professional host's trader information through its assistant (request 78, terms article 6.9), end to end: the host's agent
 * declares it with the consumer mediator, reads it back as the API answers it, changes it to name none, has a refusal named by
 * its rule, and clears it; a traveller is refused as NotAHost; an agent with no profile:write scope cannot declare it.
 */
const exposures = loadExposures(process.cwd());

let app: FastifyApplication;
let api: string;
let serial = 0;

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

async function settled(operationId: string): Promise<{ status: string }> {
  for (let attempt = 0; attempt < 600; attempt++) {
    const record = (await (await fetch(`${api}/operations/${operationId}`)).json()) as { status: string };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function account(roles: string[]): Promise<{ token: string; id: string }> {
  const email = `trader.mcp.${++serial}.${Date.now()}@example.com`;
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

async function mcp(session: McpSession) {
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
  const client = new Client({ name: 'assistant', version: 'test' });
  await client.connect(clientTransport);
  return { client, close: async () => (await client.close(), await server.close()) };
}
const as = (who: { id: string }, scopes = ['profile:read', 'profile:write']): McpSession => ({
  auth: { subjectId: who.id, role: 'USER' },
  agent: { clientId: 'assistant', scopes },
});
const refusal = (result: unknown) => refusalOf(result as { isError?: boolean; content?: unknown[] });

const GIVEN = {
  legalName: 'Acme Lodging SARL',
  registrationNumber: 'RCS 812 345 678',
  address: '1 quai de la Fosse, Nantes',
  mediator: { name: 'Médiateur du tourisme et du voyage', website: 'https://www.mtv.travel' },
};

describe('a host declares its trader information through its assistant', () => {
  it('declares it with its consumer mediator, reads it back as the API answers it, names none, and clears it', async () => {
    const host = await account(['host']);
    const { client, close } = await mcp(as(host));
    try {
      const declared = await client.callTool({ name: 'declare_trader_information', arguments: GIVEN });
      expect(declared.isError).toBeFalsy();
      expect(declared.structuredContent).toEqual(GIVEN);
      expect(await (await request('GET', '/hosts/me/trader', undefined, host.token)).json()).toEqual(GIVEN);

      const changed = await client.callTool({
        name: 'declare_trader_information',
        arguments: { ...GIVEN, mediator: null },
      });
      expect(changed.structuredContent).toEqual({ ...GIVEN, mediator: null });

      const read = await client.callTool({ name: 'get_trader_information', arguments: {} });
      expect(read.structuredContent).toEqual({ ...GIVEN, mediator: null });

      const cleared = await client.callTool({ name: 'clear_trader_information', arguments: {} });
      expect(cleared.structuredContent).toEqual({ done: true });
      expect((await request('GET', '/hosts/me/trader', undefined, host.token)).status).toBe(404);
    } finally {
      await close();
    }
  });

  it('names the rule that refuses a value, and stores nothing', async () => {
    const host = await account(['host']);
    const { client, close } = await mcp(as(host));
    try {
      const refused = await client.callTool({
        name: 'declare_trader_information',
        arguments: { ...GIVEN, mediator: { name: 'MTV', website: 'http://www.mtv.travel' } },
      });
      expect(refused.isError).toBe(true);
      expect(refusal(refused)).toMatchObject({ error: 'TraderMediatorWebsite' });
      expect((await request('GET', '/hosts/me/trader', undefined, host.token)).status).toBe(404);
    } finally {
      await close();
    }
  });

  it('refuses a traveller as NotAHost', async () => {
    const traveller = await account(['traveller']);
    const { client, close } = await mcp(as(traveller));
    try {
      const refused = await client.callTool({ name: 'declare_trader_information', arguments: GIVEN });
      expect(refusal(refused)).toMatchObject({ error: 'NotAHost' });
      expect(refusal(await client.callTool({ name: 'clear_trader_information', arguments: {} }))).toMatchObject({
        error: 'NotAHost',
      });
    } finally {
      await close();
    }
  });

  it('is not open to an agent that may only read the profile', async () => {
    const host = await account(['host']);
    const { client, close } = await mcp(as(host, ['profile:read']));
    try {
      const refused = await client.callTool({ name: 'declare_trader_information', arguments: GIVEN });
      expect(refused.isError).toBe(true);
      expect((await request('GET', '/hosts/me/trader', undefined, host.token)).status).toBe(404);
    } finally {
      await close();
    }
  });
});
