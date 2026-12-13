#!/usr/bin/env node

import 'dotenv/config';

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { photoAddresses, photoOriginsOf } from './apps';
import { loadExposures } from './exposure';
import { operations } from './operations';
import { OpenStayMcpServer } from './OpenStayMcpServer';
import { StderrLogger } from './StderrLogger';

// The MCP entry point over STDIO (ADR 99, phase 1): the same application as the HTTP one, built by the same
// composition root on the database DATABASE_URL names, serving its tools to one local client, anonymous. It does
// not listen on HTTP: the modules, the bus and the relay at start are the application's; only the channel differs.
// Logs go to standard error, since standard output is the protocol's.
const logger = new StderrLogger({ debug: process.env.MCP_DEBUG === 'true' });

try {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required: the PostgreSQL database the state is kept in');
  const application = await createApplication({ logger, databaseUrl });
  const server = new OpenStayMcpServer({
    application,
    exposures: loadExposures(process.cwd()),
    operations,
    logger,
    info: { name: 'openstay', title: 'Port Ouvert', version: process.env.npm_package_version ?? '0.1.0' },
    // The photos as the application stores them: the bucket's address, or the stand-in's at the public address (ADR 135).
    apps: {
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
