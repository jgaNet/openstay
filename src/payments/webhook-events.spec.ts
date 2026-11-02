import { openDatabase } from '../database';
import { WebhookEventStore } from './webhook-events';

describe('the webhook events handled', () => {
  it('records an event once: the first time it is kept, and not again', () => {
    const events = new WebhookEventStore(openDatabase(':memory:'));

    expect(events.keep('evt_1', 'payment.succeeded')).toBe(true);
    expect(events.keep('evt_1', 'payment.succeeded')).toBe(false);
    expect(events.keep('evt_2', 'payment.succeeded')).toBe(true);
  });

  it('keeps an event with its change, so a change that fails undoes the record of its event', () => {
    const events = new WebhookEventStore(openDatabase(':memory:'));

    expect(() =>
      events.transaction(() => {
        expect(events.keep('evt_1', 'account.updated')).toBe(true);
        throw new Error('the server stopped while the change was made');
      }),
    ).toThrow('the server stopped');

    // Nothing was kept, so the provider's next delivery of the event is handled.
    expect(events.keep('evt_1', 'account.updated')).toBe(true);
  });

  it('keeps an event recorded with its change when the change is made', () => {
    const events = new WebhookEventStore(openDatabase(':memory:'));

    events.transaction(() => {
      events.keep('evt_1', 'account.updated');
    });
    expect(events.keep('evt_1', 'account.updated')).toBe(false);
  });
});
