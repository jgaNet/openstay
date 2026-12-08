import { DomainEvent } from '@Architecture/Domain';

/** A device of an account was subscribed to its push notices (ADR 128): the notices the account is owed are pushed to it too. */
export class PushSubscribedEvent extends DomainEvent<{ subscriptionId: string; accountId: string }> {}

/**
 * A device's subscription ended: its account turned it off, another account subscribed the same device, or the push service said
 * the device no longer answers. Nothing is pushed to it any more.
 */
export class PushSubscriptionEndedEvent extends DomainEvent<{
  subscriptionId: string;
  accountId: string;
  why: 'unsubscribed' | 'replaced' | 'expired';
}> {}
