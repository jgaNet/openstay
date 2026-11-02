import { openFixture, testDatabase } from '../testing/database';
import { WebhookEvents } from './webhook-events';
import type { ProviderEvent } from './webhook';

const event = (id: string): ProviderEvent => ({ id, type: 'payment.failed', created: 1, data: { id: 'pay_1' } });

describe('applying a webhook event once', () => {
  it('applies an event once: the same id again changes nothing and is reported as not applied', async () => {
    const database = await openFixture(await testDatabase());
    const events = new WebhookEvents(database);
    let applied = 0;

    expect(
      await events.receive(event('evt_1'), () => {
        applied++;
      }),
    ).toBe(true);
    expect(
      await events.receive(event('evt_1'), () => {
        applied++;
      }),
    ).toBe(false);
    expect(applied).toBe(1);
  });

  it('keeps the change and the record together: an event whose change fails is not recorded, so its next delivery applies it', async () => {
    const database = await openFixture(await testDatabase());
    const events = new WebhookEvents(database);
    await database.exec('CREATE TABLE touched (n INTEGER)');
    const touch = () => database.exec('INSERT INTO touched (n) VALUES (1)');

    await expect(
      events.receive(event('evt_1'), async () => {
        await touch();
        throw new Error('stopped while applying');
      }),
    ).rejects.toThrow('stopped while applying');
    expect(await database.prepare('SELECT COUNT(*) AS n FROM touched').get()).toEqual({ n: 0 });

    expect(await events.receive(event('evt_1'), touch)).toBe(true);
    expect(await database.prepare('SELECT COUNT(*) AS n FROM touched').get()).toEqual({ n: 1 });
  });

  it('applies different events each once, whatever their order', async () => {
    const database = await openFixture(await testDatabase());
    const events = new WebhookEvents(database);
    const seen: string[] = [];

    for (const id of ['evt_2', 'evt_1', 'evt_2', 'evt_1', 'evt_3']) {
      await events.receive(event(id), () => {
        seen.push(id);
      });
    }
    expect(seen).toEqual(['evt_2', 'evt_1', 'evt_3']);
  });
});
