/**
 * The provider's events Payments has applied, created with the application's database (Bootstrap/Fastify/database.ts). An
 * event id is one event's alone: a second delivery of it finds the row and changes nothing (docs/adr/0031-webhooks-as-they-come.md).
 */
export const providerEventSchema = `
  CREATE TABLE IF NOT EXISTS provider_events (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL
  );
`;
