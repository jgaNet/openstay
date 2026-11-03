import { openDatabase, type Database } from '../database';
import { testDatabaseUrl } from '../testing/test-database';
import { WebhookEventStore } from './webhook-events';

describe('the webhook events handled', () => {
  let db: Database;

  beforeEach(async () => {
    db = await openDatabase(await testDatabaseUrl());
  });

  afterEach(async () => {
    await db.close();
  });

  it('records an event once: the first time it is kept, and not again', async () => {
    const events = new WebhookEventStore(db);

    expect(await events.keep('evt_1', 'payment.succeeded')).toBe(true);
    expect(await events.keep('evt_1', 'payment.succeeded')).toBe(false);
    expect(await events.keep('evt_2', 'payment.succeeded')).toBe(true);
  });

  it('keeps an event with its change, so a change that fails undoes the record of its event', async () => {
    const events = new WebhookEventStore(db);

    await expect(
      events.transaction(async () => {
        expect(await events.keep('evt_1', 'account.updated')).toBe(true);
        throw new Error('the server stopped while the change was made');
      }),
    ).rejects.toThrow('the server stopped');

    // Nothing was kept, so the provider's next delivery of the event is handled.
    expect(await events.keep('evt_1', 'account.updated')).toBe(true);
  });

  it('keeps an event recorded with its change when the change is made', async () => {
    const events = new WebhookEventStore(db);

    await events.transaction(async () => {
      await events.keep('evt_1', 'account.updated');
    });
    expect(await events.keep('evt_1', 'account.updated')).toBe(false);
  });
});
