#!/usr/bin/env node

import 'dotenv/config';

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { systemClock } from '@Architecture/Infrastructure/Clock/SystemClock';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { akosteClock } from '@SharedKernel/Application/Clock';

import { photoAddresses, photoOriginsOf } from './apps';
import { loadExposures } from './exposure';
import { operations } from './operations';
import { AkosteMcpServer } from './AkosteMcpServer';
import { StderrLogger } from './StderrLogger';

// The MCP entry point over STDIO (ADR 99, phase 1): the same application as the HTTP one, built by the same
// composition root on the database DATABASE_URL names, serving its tools to one local client, anonymous. It does
// not listen on HTTP, and does none of the work nobody asks for (ADR 158): no migration, no relay at start, no sweep, no
// notice sent, no account marked — those are the API server's, and a client started against a database pays, refunds and
// emails nobody by itself. The modules and the bus are the application's; only the channel differs.
// Logs go to standard error, since standard output is the protocol's.
const logger = new StderrLogger({ debug: process.env.MCP_DEBUG === 'true' });

try {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required: the PostgreSQL database the state is kept in');
  const application = await createApplication({ logger, databaseUrl, background: false });
  const server = new AkosteMcpServer({
    application,
    exposures: loadExposures(process.cwd()),
    operations,
    logger,
    // Akoste's date, as the API server reads it: the machine's time plus CLOCK_OFFSET_DAYS days (ADR 59), for the composed tools.
    clock: akosteClock(Number(process.env.CLOCK_OFFSET_DAYS || 0), systemClock),
    // A calendar's address is handed out whole when the public URL is named (ADR 227); from the API's root otherwise.
    api: () => `${process.env.PUBLIC_URL ?? ''}/${process.env.API_PREFIX || 'v1'}`,
    info: { name: 'akoste', title: 'Akoste', version: process.env.npm_package_version ?? '0.1.0' },
    // The photos as the application stores them: the bucket's address, or the stand-in's at the public address (ADR 135).
    apps: {
      domain: String(process.env.WEB_ORIGINS || '')
        .split(',')
        .map(origin => origin.trim())
        .find(origin => origin.startsWith('https://')),
      photoOrigins: () =>
        photoOriginsOf(
          photoAddresses({
            gcsBucket: process.env.GCS_PHOTOS_BUCKET || undefined,
            gcsPublicUrl: process.env.GCS_PHOTOS_PUBLIC_URL || undefined,
            localBaseUrl: process.env.PUBLIC_URL || undefined,
          }),
        ),
    },
  });
  await server.connect(new StdioServerTransport());
  logger.info('MCP server ready over STDIO', { tools: server.tools().length });
  const stop = async () => {
    await server.close();
    await application.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} catch (error) {
  logger.error('The MCP server could not start', error);
  process.exit(1);
}
