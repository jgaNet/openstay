#!/usr/bin/env node

import 'dotenv/config';

import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';

import { createApplication } from './createApplication';

// The process entry point: build the application and serve it, on the port its composition
// reads (PORT), with the state in the PostgreSQL database DATABASE_URL names. Everything else is in
// createApplication.ts, so that tests can build the same application without listening here.
const logger = new ConsoleLogger({ debug: false });

try {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required: the PostgreSQL database the state is kept in');
  const app = await createApplication({ logger, databaseUrl });
  await app.start();
} catch (error) {
  logger.error('The application could not start', error);
  process.exit(1);
}
