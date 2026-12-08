import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { PushSubscribedEvent, PushSubscriptionEndedEvent } from './PushSubscriptionEvents';
import { InvalidPushSubscription, NotYourPushSubscription } from './PushSubscriptionExceptions';

export interface PushSubscriptionSnapshot {
  id: string;
  accountId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  subscribedAt: string;
  /** When it ended, null while it stands. */
  endedAt: string | null;
  version: number;
}

/** What a browser hands over when it subscribes (the Push API's `PushSubscription.toJSON()`): where to push, and its two keys. */
export interface DeviceSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const BASE64URL = /^[A-Za-z0-9_-]+=*$/;
const MAX_ENDPOINT = 2048;
const MAX_KEY = 256;

/**
 * One device of one account subscribed to its push notices (ADR 129). The device is its endpoint: the address the browser's push
 * service gave it, which no two devices share. A subscription is a second way to tell what a notice tells, never a second set of
 * preferences: the kinds an account turned off are owed nothing, by email or by push. It ends when its account turns it off, when
 * another account subscribes the same device (the device changed hands; the last account signed in on it is told), or when the push
 * service says the device no longer answers. An ended subscription stays, with the time it ended.
 */
export class PushSubscription extends AggregateRoot {
  readonly #accountId: Id;
  readonly #device: DeviceSubscription;
  readonly #subscribedAt: Date;
  #endedAt: Date | null;

  private constructor(
    id: Id,
    accountId: Id,
    device: DeviceSubscription,
    subscribedAt: Date,
    endedAt: Date | null,
    version: number,
  ) {
    super(id, version);
    this.#accountId = accountId;
    this.#device = device;
    this.#subscribedAt = subscribedAt;
    this.#endedAt = endedAt;
  }

  /**
   * Subscribes a device for an account. Refused when the endpoint is not an https address, or a key is missing or is not base64url
   * (InvalidPushSubscription). Records `PushSubscribed`.
   */
  static subscribe({
    accountId,
    device,
    at,
  }: {
    accountId: Id;
    device: DeviceSubscription;
    at: Date;
  }): IResult<PushSubscription> {
    const valid = validate(device);
    if (valid.isFailure()) return valid;

    const subscription = new PushSubscription(Id.generate(), accountId, { ...device }, at, null, 0);
    subscription.record(
      PushSubscribedEvent.set({ subscriptionId: subscription._id.value, accountId: accountId.value }),
    );
    return Result.ok(subscription);
  }

  /** Rebuilds a subscription from storage. It records nothing, and throws on what it cannot read. */
  static fromSnapshot(snapshot: PushSubscriptionSnapshot): PushSubscription {
    const subscribedAt = new Date(snapshot.subscribedAt);
    if (Number.isNaN(subscribedAt.getTime())) {
      throw new Error(`PushSubscription ${snapshot.id} holds an invalid subscribedAt`);
    }
    const endedAt = snapshot.endedAt === null ? null : new Date(snapshot.endedAt);
    if (endedAt && Number.isNaN(endedAt.getTime())) {
      throw new Error(`PushSubscription ${snapshot.id} holds an invalid endedAt`);
    }
    const device = { endpoint: snapshot.endpoint, p256dh: snapshot.p256dh, auth: snapshot.auth };
    if (validate(device).isFailure()) throw new Error(`PushSubscription ${snapshot.id} holds an invalid device`);

    return new PushSubscription(
      new Id(snapshot.id),
      new Id(snapshot.accountId),
      device,
      subscribedAt,
      endedAt,
      snapshot.version,
    );
  }

  /**
   * Its account turns it off: refused to anyone else (NotYourPushSubscription). Ending one that has ended changes nothing, so a
   * page that asks twice is answered the same. Records `PushSubscriptionEnded`.
   */
  unsubscribe({ by, at }: { by: Id; at: Date }): IResult<undefined> {
    if (!this.#accountId.equals(by)) return Result.fail(new NotYourPushSubscription());
    if (this.#endedAt) return Result.ok();
    this.#endedAt = at;
    this.record(
      PushSubscriptionEndedEvent.set({
        subscriptionId: this._id.value,
        accountId: this.#accountId.value,
        why: 'unsubscribed',
      }),
    );
    return Result.ok();
  }

  /** Another account subscribed the same device: this one is told nothing more on it. */
  replace(at: Date): void {
    if (this.#endedAt) return;
    this.#endedAt = at;
    this.record(
      PushSubscriptionEndedEvent.set({
        subscriptionId: this._id.value,
        accountId: this.#accountId.value,
        why: 'replaced',
      }),
    );
  }

  /** The push service said the device no longer answers (it was unsubscribed in the browser, or the browser is gone). */
  expire(at: Date): void {
    if (this.#endedAt) return;
    this.#endedAt = at;
    this.record(
      PushSubscriptionEndedEvent.set({
        subscriptionId: this._id.value,
        accountId: this.#accountId.value,
        why: 'expired',
      }),
    );
  }

  get accountId(): Id {
    return this.#accountId;
  }

  get endpoint(): string {
    return this.#device.endpoint;
  }

  /** Whether notices are still pushed to the device. */
  get stands(): boolean {
    return this.#endedAt === null;
  }

  toSnapshot(): PushSubscriptionSnapshot {
    return {
      id: this._id.value,
      accountId: this.#accountId.value,
      ...this.#device,
      subscribedAt: this.#subscribedAt.toISOString(),
      endedAt: this.#endedAt?.toISOString() ?? null,
      version: this.version,
    };
  }
}

function validate(device: DeviceSubscription): IResult<undefined> {
  let url: URL;
  try {
    url = new URL(device.endpoint);
  } catch {
    return Result.fail(new InvalidPushSubscription('the endpoint is not an address'));
  }
  if (url.protocol !== 'https:' || device.endpoint.length > MAX_ENDPOINT) {
    return Result.fail(new InvalidPushSubscription('the endpoint is not an https address'));
  }
  for (const key of [device.p256dh, device.auth]) {
    if (!key || key.length > MAX_KEY || !BASE64URL.test(key)) {
      return Result.fail(new InvalidPushSubscription('a key is missing or is not base64url'));
    }
  }
  return Result.ok();
}
