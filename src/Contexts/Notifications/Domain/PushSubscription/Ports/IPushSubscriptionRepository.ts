import { IResult } from '@Architecture/Domain';

import { PushSubscription } from '@Contexts/Notifications/Domain/PushSubscription/PushSubscription';

/** The devices subscribed to push notices (ADR 128). A device is its endpoint: at most one subscription to it stands at a time. */
export interface IPushSubscriptionRepository {
  findById(id: string): Promise<PushSubscription | null>;
  /** The subscription that stands for this endpoint, whichever account it is for; null when none does. */
  findStandingByEndpoint(endpoint: string): Promise<PushSubscription | null>;
  save(subscription: PushSubscription): Promise<IResult<undefined>>;
}
