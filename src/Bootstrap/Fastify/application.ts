#!/usr/bin/env node

import 'dotenv/config';

import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';

import { createApplication } from './createApplication';
import { shutdownOn } from './shutdown';

// The process entry point: build the application and serve it, on the port its composition
// reads (PORT), with the state in the PostgreSQL database DATABASE_URL names. Everything else is in
// createApplication.ts, so that tests can build the same application without listening here.
const logger = new ConsoleLogger({ debug: false });

try {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required: the PostgreSQL database the state is kept in');
  const app = await createApplication({ logger, databaseUrl });
  await app.start();
  // The orchestrator's signal stops the process cleanly (ADR 200). As PID 1 in its container, node has no handler of its own for it:
  // without this one, the signal was ignored and the process killed at the end of the grace period, in the middle of what it did.
  const shutdown = shutdownOn(app, {
    drainMs: Number(process.env.SHUTDOWN_DRAIN_SECONDS ?? 5) * 1000,
    forceAfterMs: Number(process.env.SHUTDOWN_FORCE_SECONDS ?? 30) * 1000,
    exit: code => process.exit(code),
    log: (message, error) => (error ? logger.error(message, error) : logger.info(message)),
  });
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
} catch (error) {
  logger.error('The application could not start', error);
  process.exit(1);
}
