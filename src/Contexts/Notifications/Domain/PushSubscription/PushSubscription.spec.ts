import { Id } from '@Architecture/Domain';

import { PushSubscription } from '@Contexts/Notifications/Domain/PushSubscription/PushSubscription';

const at = new Date('2026-12-08T10:00:00Z');
const owner = new Id('account-1');
const device = {
  endpoint: 'https://push.example.test/device',
  p256dh: 'BNcRdreALRFXTkOOUHK1Et',
  auth: 'tBHItJI5svbpez7KI4CCXg',
};

const subscribed = () => {
  const result = PushSubscription.subscribe({ accountId: owner, device, at });
  if (result.isFailure()) throw result.error;
  return result.data;
};

describe('a push subscription', () => {
  it('subscribes a device for an account and records it', () => {
    const subscription = subscribed();
    expect(subscription.stands).toBe(true);
    expect(subscription.pullDomainEvents().map(event => event.constructor.name)).toEqual(['PushSubscribedEvent']);
  });

  it('refuses an endpoint that is not https, and a key that is not base64url', () => {
    const plain = PushSubscription.subscribe({
      accountId: owner,
      device: { ...device, endpoint: 'http://x.test/' },
      at,
    });
    const badKey = PushSubscription.subscribe({ accountId: owner, device: { ...device, auth: 'not base64!' }, at });
    const noKey = PushSubscription.subscribe({ accountId: owner, device: { ...device, p256dh: '' }, at });
    for (const result of [plain, badKey, noKey]) {
      expect(result.isFailure()).toBe(true);
      expect(result.error?.type).toBe('InvalidPushSubscription');
    }
  });

  it('is turned off by its account only, and turning it off twice changes nothing', () => {
    const subscription = subscribed();
    subscription.pullDomainEvents();

    const refused = subscription.unsubscribe({ by: new Id('account-2'), at });
    expect(refused.error?.type).toBe('NotYourPushSubscription');
    expect(subscription.stands).toBe(true);

    expect(subscription.unsubscribe({ by: owner, at }).isSuccess()).toBe(true);
    expect(subscription.unsubscribe({ by: owner, at }).isSuccess()).toBe(true);
    expect(subscription.stands).toBe(false);
    expect(subscription.pullDomainEvents()).toHaveLength(1);
  });

  it('ends when replaced or expired, once, and is rebuilt as it was stored without recording anything', () => {
    const subscription = subscribed();
    subscription.expire(at);
    subscription.replace(at);
    const events = subscription.pullDomainEvents();
    expect(events).toHaveLength(2);

    const rebuilt = PushSubscription.fromSnapshot(subscription.toSnapshot());
    expect(rebuilt.stands).toBe(false);
    expect(rebuilt.pullDomainEvents()).toHaveLength(0);
    expect(() => PushSubscription.fromSnapshot({ ...subscription.toSnapshot(), subscribedAt: 'never' })).toThrow();
  });
});
