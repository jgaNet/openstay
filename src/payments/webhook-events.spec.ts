import { Database, openDatabase } from '../database';
import { newTestDatabase, TestDatabase } from '../test-database';
import type { ProviderEvent } from './webhooks';
import { EventApplier, WebhookEvents } from './webhook-events';

const eventOf = (id: string, type = 'payment.succeeded'): ProviderEvent => ({
  id,
  type,
  created: 1_800_000_000,
  data: {},
});

describe('the provider webhook events', () => {
  let testDatabase: TestDatabase;
  let database: Database;

  beforeEach(async () => {
    testDatabase = await newTestDatabase();
    database = await openDatabase(testDatabase.url);
    await database.run('CREATE TABLE marks (seq BIGSERIAL PRIMARY KEY, id TEXT NOT NULL)');
  });

  afterEach(async () => {
    await database.close();
    await testDatabase.drop();
  });

  /** An applier that records each event it is given, and writes a mark for it into the database. */
  function recorder(): EventApplier & { applied: string[] } {
    const applied: string[] = [];
    return {
      applied,
      async apply(event) {
        applied.push(event.id);
        await database.run('INSERT INTO marks (id) VALUES (?)', [event.id]);
      },
    };
  }

  async function marks(): Promise<string[]> {
    return (await database.all<{ id: string }>('SELECT id FROM marks ORDER BY seq')).map(m => m.id);
  }

  it('applies an event once: a repeat with the same id is answered and applies nothing', async () => {
    const applier = recorder();
    const events = new WebhookEvents(database, [applier]);

    await events.receive(eventOf('evt_1'));
    await events.receive(eventOf('evt_1'));

    expect(applier.applied).toEqual(['evt_1']);
    expect(await marks()).toEqual(['evt_1']);
  });

  it('applies each of two events with different ids', async () => {
    const applier = recorder();
    const events = new WebhookEvents(database, [applier]);

    await events.receive(eventOf('evt_1'));
    await events.receive(eventOf('evt_2', 'payment.failed'));

    expect(await marks()).toEqual(['evt_1', 'evt_2']);
  });

  it('gives an event to every applier, in order', async () => {
    const order: string[] = [];
    const first: EventApplier = { apply: async event => void order.push(`first:${event.id}`) };
    const second: EventApplier = { apply: async event => void order.push(`second:${event.id}`) };

    await new WebhookEvents(database, [first, second]).receive(eventOf('evt_1'));

    expect(order).toEqual(['first:evt_1', 'second:evt_1']);
  });

  it('applies an event again when it failed part-way: what it wrote is rolled back, and nothing is recorded', async () => {
    let attempts = 0;
    const flaky: EventApplier = {
      async apply(event) {
        attempts += 1;
        await database.run('INSERT INTO marks (id) VALUES (?)', [event.id]);
        if (attempts === 1) {
          throw new Error('the server crashed while handling the event');
        }
      },
    };
    const events = new WebhookEvents(database, [flaky]);

    await expect(events.receive(eventOf('evt_1'))).rejects.toThrow('the server crashed');
    expect(await marks()).toEqual([]);

    await events.receive(eventOf('evt_1'));
    await events.receive(eventOf('evt_1'));

    expect(attempts).toBe(2);
    expect(await marks()).toEqual(['evt_1']);
  });

  it('keeps the record across a restart, so a repeat after one is still applied once', async () => {
    await new WebhookEvents(database, [recorder()]).receive(eventOf('evt_1'));
    await database.close();

    database = await openDatabase(testDatabase.url);
    const applier = recorder();
    await new WebhookEvents(database, [applier]).receive(eventOf('evt_1'));

    expect(applier.applied).toEqual([]);
  });
});
