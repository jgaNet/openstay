import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../database';
import type { ProviderEvent } from './webhooks';
import { EventApplier, WebhookEvents } from './webhook-events';

const eventOf = (id: string, type = 'payment.succeeded'): ProviderEvent => ({
  id,
  type,
  created: 1_800_000_000,
  data: {},
});

describe('the provider webhook events', () => {
  let folder: string;
  let database: DatabaseSync;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-events-'));
    database = openDatabase(join(folder, 'events.db'));
    database.exec('CREATE TABLE marks (id TEXT NOT NULL)');
  });

  afterEach(() => {
    database.close();
    rmSync(folder, { recursive: true, force: true });
  });

  /** An applier that records each event it is given, and writes a mark for it into the database. */
  function recorder(): EventApplier & { applied: string[] } {
    const applied: string[] = [];
    return {
      applied,
      apply(event) {
        applied.push(event.id);
        database.prepare('INSERT INTO marks (id) VALUES (?)').run(event.id);
      },
    };
  }

  const marks = () =>
    (database.prepare('SELECT id FROM marks ORDER BY rowid').all() as { id: string }[]).map(m => m.id);

  it('applies an event once: a repeat with the same id is answered and applies nothing', () => {
    const applier = recorder();
    const events = new WebhookEvents(database, [applier]);

    events.receive(eventOf('evt_1'));
    events.receive(eventOf('evt_1'));

    expect(applier.applied).toEqual(['evt_1']);
    expect(marks()).toEqual(['evt_1']);
  });

  it('applies each of two events with different ids', () => {
    const applier = recorder();
    const events = new WebhookEvents(database, [applier]);

    events.receive(eventOf('evt_1'));
    events.receive(eventOf('evt_2', 'payment.failed'));

    expect(marks()).toEqual(['evt_1', 'evt_2']);
  });

  it('gives an event to every applier, in order', () => {
    const order: string[] = [];
    const first: EventApplier = { apply: event => order.push(`first:${event.id}`) };
    const second: EventApplier = { apply: event => order.push(`second:${event.id}`) };

    new WebhookEvents(database, [first, second]).receive(eventOf('evt_1'));

    expect(order).toEqual(['first:evt_1', 'second:evt_1']);
  });

  it('applies an event again when it failed part-way: what it wrote is rolled back, and nothing is recorded', () => {
    let attempts = 0;
    const flaky: EventApplier = {
      apply(event) {
        attempts += 1;
        database.prepare('INSERT INTO marks (id) VALUES (?)').run(event.id);
        if (attempts === 1) {
          throw new Error('the server crashed while handling the event');
        }
      },
    };
    const events = new WebhookEvents(database, [flaky]);

    expect(() => events.receive(eventOf('evt_1'))).toThrow('the server crashed');
    expect(marks()).toEqual([]);

    events.receive(eventOf('evt_1'));
    events.receive(eventOf('evt_1'));

    expect(attempts).toBe(2);
    expect(marks()).toEqual(['evt_1']);
  });

  it('keeps the record across a restart, so a repeat after one is still applied once', () => {
    const path = join(folder, 'events.db');
    new WebhookEvents(database, [recorder()]).receive(eventOf('evt_1'));
    database.close();

    database = openDatabase(path);
    const applier = recorder();
    new WebhookEvents(database, [applier]).receive(eventOf('evt_1'));

    expect(applier.applied).toEqual([]);
  });
});
