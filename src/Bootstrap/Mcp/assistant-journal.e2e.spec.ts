import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { loadExposures } from './exposure';
import { operations } from './operations';
import { AkosteMcpServer, refusalOf, type McpSession } from './AkosteMcpServer';
import { PostgresAssistantJournal, type JournalSummary } from './AssistantJournal';

/**
 * The assistant's journal, end to end (ADR 172): each call a session makes is counted in the database, anonymously, by client, tool,
 * outcome and refusal; a composed tool counts once, not the tools it asks; an administrator reads the sum, anyone else is refused.
 * Who is an administrator is Accounts' answer in production; here the suite says it.
 */
const ADMINISTRATOR = 'the-administrator';
let app: FastifyApplication;
let database: PostgresDatabase;
let journal: PostgresAssistantJournal;
const exposures = loadExposures(process.cwd());

beforeAll(async () => {
  const databaseUrl = await createEphemeralUrl();
  app = await createApplication({ databaseUrl });
  await app.start(0);
  database = await PostgresDatabase.open(databaseUrl);
  journal = new PostgresAssistantJournal(
    database,
    () => new Date(),
    async id => id === ADMINISTRATOR,
  );
  await database.migrate();
});
afterAll(async () => {
  await database.close();
  await app.stop();
});

async function mcp(session: McpSession = {}): Promise<{ client: Client; close(): Promise<void> }> {
  const server = new AkosteMcpServer({
    application: app,
    exposures,
    operations,
    logger: new ConsoleLogger({ debug: false }),
    session,
    info: { name: 'akoste', version: 'test' },
    journal,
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

const refusal = (result: unknown) => refusalOf(result as { isError?: boolean; content?: unknown[] });

/** The journal counts after the call answers: the suite waits for the count it expects. */
async function read(client: Client, until: (summary: JournalSummary) => boolean): Promise<JournalSummary> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const summary = (await client.callTool({ name: 'get_assistant_journal', arguments: { days: 1 } }))
      .structuredContent as unknown as JournalSummary;
    if (until(summary)) return summary;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error('The journal never counted the calls');
}

describe('the assistant’s journal (ADR 172)', () => {
  it('counts each call anonymously, a composed tool once, and answers the sum to an administrator alone', async () => {
    const assistant = await mcp({ agent: { clientId: 'assistant-j', scopes: [] } });
    await assistant.client.callTool({ name: 'search_accommodations', arguments: { city: 'Nowhere-journal' } });
    await assistant.client.callTool({ name: 'show_search_results', arguments: { city: 'Nowhere-journal' } });
    await assistant.client.callTool({ name: 'get_quote', arguments: { wrong: true } });
    await assistant.client.callTool({ name: 'no_such_tool', arguments: {} });
    await assistant.client.callTool({
      name: 'search_flexible_dates',
      arguments: { city: 'Nowhere-journal', from: '2027-05-01', to: '2027-05-10', nights: 2 },
    });
    await assistant.close();

    const someone = await mcp({ auth: { subjectId: 'someone', role: 'USER' } });
    expect(refusal(await someone.client.callTool({ name: 'get_assistant_journal', arguments: {} }))).toMatchObject({
      error: 'NotAllowed',
      status: 403,
    });
    await someone.close();
    const anonymous = await mcp();
    expect(refusal(await anonymous.client.callTool({ name: 'get_assistant_journal', arguments: {} }))).toMatchObject({
      error: 'AuthenticationRequired',
      status: 401,
    });
    await anonymous.close();

    const administrator = await mcp({ auth: { subjectId: ADMINISTRATOR, role: 'USER' } });
    const summary = await read(administrator.client, found =>
      found.clients.some(client => client.client === 'assistant-j' && client.calls === 5),
    );
    const tool = (name: string) => summary.tools.find(each => each.tool === name);
    expect(tool('search_accommodations')).toMatchObject({ calls: 1, ok: 1 });
    expect(tool('search_flexible_dates')).toMatchObject({ calls: 1, ok: 1 });
    expect(summary.failures).toEqual(
      expect.arrayContaining([
        { outcome: 'invalid-input', tool: 'get_quote', count: 1 },
        { outcome: 'unknown-tool', tool: 'no_such_tool', count: 1 },
      ]),
    );
    expect(summary.twins).toEqual(
      expect.arrayContaining([
        { view: 'show_search_results', data: 'search_accommodations', viewCalls: 1, dataCalls: 1 },
      ]),
    );
    // Nothing says who called, or with what.
    expect(JSON.stringify(summary)).not.toContain('Nowhere-journal');
    expect(JSON.stringify(summary)).not.toContain('someone');
    await administrator.close();
  });
});
