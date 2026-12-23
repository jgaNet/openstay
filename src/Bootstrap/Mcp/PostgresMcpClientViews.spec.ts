import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { McpClientViews } from './AkosteMcpServer';
import { PostgresMcpClientViews } from './PostgresMcpClientViews';

/** What an assistant's client said of the views at its initialisation, read by the copy of the API that lists its tools (ADR 220). */
describe('PostgresMcpClientViews', () => {
  let database: PostgresDatabase;
  let store: PostgresMcpClientViews;

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    store = new PostgresMcpClientViews(database);
    await database.migrate();
  });
  afterEach(() => database.close());

  it('lets the copy that lists the tools know what the client said to the copy that initialised it', async () => {
    const initialised = new McpClientViews(store);
    const listing = new McpClientViews(new PostgresMcpClientViews(database));

    await listing.refresh('client-1');
    expect(listing.renders('client-1')).toBeUndefined();

    initialised.remember('client-1', false);
    await initialised.settled();
    await listing.refresh('client-1');
    expect(listing.renders('client-1')).toBe(false);

    initialised.remember('client-1', true);
    await initialised.settled();
    await listing.refresh('client-1');
    expect(listing.renders('client-1')).toBe(true);
  });

  it('keeps each client apart', async () => {
    const views = new McpClientViews(store);
    views.remember('client-1', true);
    views.remember('client-2', false);
    await views.settled();
    expect(await store.renders('client-1')).toBe(true);
    expect(await store.renders('client-2')).toBe(false);
    expect(await store.renders('client-3')).toBeUndefined();
  });
});
