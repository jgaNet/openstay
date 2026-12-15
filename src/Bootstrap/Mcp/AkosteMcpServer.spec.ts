import { Result } from '@Architecture/Domain';
import { ExecutionContext, Logger } from '@Architecture/Application';

import { AkosteMcpServer, AkosteMcpServerOptions, McpCatalogue } from './AkosteMcpServer';
import { Exposure } from './exposure';
import { Operation } from './table';

/**
 * The catalogue is built once and served by every server built over it (H2, ADR 158): the remote transport builds a server per
 * request, bound to its caller, and none of them compiles a schema again.
 */
const quiet = () => undefined;
const logger: Logger = { info: quiet, warn: quiet, error: quiet, debug: quiet };

let inputReads = 0;
const operation: Operation = {
  name: 'GetThing',
  kind: 'query',
  context: 'Things',
  anonymous: true,
  idempotent: true,
  get input() {
    inputReads++;
    return { type: 'object', required: ['id'], properties: { id: { type: 'string' } } };
  },
  output: { type: 'object', properties: { id: { type: 'string' } } },
  async run(input) {
    return Result.ok({ id: input.id, secret: 'projected away' });
  },
};
const exposure: Exposure = {
  operation: 'GetThing',
  context: 'Things',
  mcp: {
    name: 'get_thing',
    description: 'Reads a thing.',
    read_only: true,
    risk: 'L0',
    approval: 'none',
    profile: false,
    file_params: [],
    open_world: false,
  },
  security: { caller: 'anyone', scopes: [] },
  execution: { idempotent: true },
};
const application = {
  executionContext: (traceId: string) => ({ traceId, auth: {} }) as unknown as ExecutionContext,
} as unknown as AkosteMcpServerOptions['application'];

it('compiles each tool once, at start, whatever the number of servers and calls over it', async () => {
  const catalogue = new McpCatalogue({ exposures: [exposure], operations: [operation] });
  const compiled = inputReads;
  for (let request = 0; request < 5; request++) {
    const server = new AkosteMcpServer({ application, catalogue, logger, session: { traceId: `t-${request}` } });
    const answered = await server.call('get_thing', { id: `thing-${request}` });
    expect(answered.structuredContent).toEqual({ id: `thing-${request}` });
    expect((await server.call('get_thing', {})).isError).toBe(true);
  }
  expect(inputReads).toBe(compiled);
});

it('refuses to build a catalogue that contradicts the table', () => {
  expect(
    () => new McpCatalogue({ exposures: [{ ...exposure, operation: 'Missing' }], operations: [operation] }),
  ).toThrow(/contradict/);
});
