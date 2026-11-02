import { openDatabase } from '../database';
import { WebhookEvents } from './webhook-events';
import type { ProviderEvent } from './webhook';

const event = (id: string): ProviderEvent => ({ id, type: 'payment.failed', created: 1, data: { id: 'pay_1' } });

describe('applying a webhook event once', () => {
  it('applies an event once: the same id again changes nothing and is reported as not applied', () => {
    const database = openDatabase(':memory:');
    const events = new WebhookEvents(database);
    let applied = 0;

    expect(events.receive(event('evt_1'), () => applied++)).toBe(true);
    expect(events.receive(event('evt_1'), () => applied++)).toBe(false);
    expect(applied).toBe(1);
    database.close();
  });

  it('keeps the change and the record together: an event whose change fails is not recorded, so its next delivery applies it', () => {
    const database = openDatabase(':memory:');
    const events = new WebhookEvents(database);
    database.exec('CREATE TABLE touched (n INTEGER)');
    const touch = () => database.exec('INSERT INTO touched (n) VALUES (1)');

    expect(() =>
      events.receive(event('evt_1'), () => {
        touch();
        throw new Error('stopped while applying');
      }),
    ).toThrow('stopped while applying');
    expect(database.prepare('SELECT COUNT(*) AS n FROM touched').get()).toEqual({ n: 0 });

    expect(events.receive(event('evt_1'), touch)).toBe(true);
    expect(database.prepare('SELECT COUNT(*) AS n FROM touched').get()).toEqual({ n: 1 });
    database.close();
  });

  it('applies different events each once, whatever their order', () => {
    const database = openDatabase(':memory:');
    const events = new WebhookEvents(database);
    const seen: string[] = [];

    for (const id of ['evt_2', 'evt_1', 'evt_2', 'evt_1', 'evt_3']) {
      events.receive(event(id), () => seen.push(id));
    }
    expect(seen).toEqual(['evt_2', 'evt_1', 'evt_3']);
    database.close();
  });
});
