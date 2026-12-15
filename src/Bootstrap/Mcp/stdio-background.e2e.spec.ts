import { Client } from 'pg';

import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { loadExposures } from './exposure';
import { operations } from './operations';
import { AkosteMcpServer } from './AkosteMcpServer';

/**
 * The application the STDIO entry builds does none of the work nobody asks for (ADR 158): it migrates nothing, relays nothing,
 * runs no sweep and sends no notice; it serves its tools over the tables the API's server made.
 */
const tablesOf = async (url: string): Promise<number> => {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(
      `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog', 'information_schema')`,
    );
    return rows[0].n as number;
  } finally {
    await client.end();
  }
};

it('makes no table on a database the server never migrated', async () => {
  const url = await createEphemeralUrl();
  const app = await createApplication({ databaseUrl: url, background: false, jobsIntervalSeconds: 1 });
  try {
    expect(await tablesOf(url)).toBe(0);
  } finally {
    await app.stop();
  }
});

it('serves its tools over the tables the server made', async () => {
  const url = await createEphemeralUrl();
  const server = await createApplication({ databaseUrl: url });
  await server.stop();
  const made = await tablesOf(url);
  expect(made).toBeGreaterThan(0);

  const app = await createApplication({ databaseUrl: url, background: false });
  try {
    const quiet = () => undefined;
    const mcp = new AkosteMcpServer({
      application: app,
      exposures: loadExposures(process.cwd()),
      operations,
      logger: { info: quiet, warn: quiet, error: quiet, debug: quiet },
    });
    const found = await mcp.call('search_accommodations', { city: 'Paris' });
    expect(found.isError).toBeFalsy();
    expect(await tablesOf(url)).toBe(made);
  } finally {
    await app.stop();
  }
});
