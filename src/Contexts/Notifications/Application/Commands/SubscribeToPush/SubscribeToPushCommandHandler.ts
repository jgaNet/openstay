import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { PushSubscription } from '@Contexts/Notifications/Domain/PushSubscription/PushSubscription';
import { IPushSubscriptionRepository } from '@Contexts/Notifications/Domain/PushSubscription/Ports/IPushSubscriptionRepository';

import { SubscribeToPushCommandEvent } from './SubscribeToPushCommandEvent';

/**
 * Subscribes the caller's device to its push notices (ADR 128). A device is its endpoint: when it stands for the caller already, the
 * same subscription answers, so a page that subscribes again changes nothing; when it stands for another account, the device changed
 * hands and that subscription ends, replaced by the caller's. Answers the subscription's id.
 */
export class SubscribeToPushCommandHandler extends CommandHandler<SubscribeToPushCommandEvent> {
  constructor(
    private readonly subscriptions: IPushSubscriptionRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SubscribeToPushCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Notifications');
    if (by.isFailure()) return by;

    const at = this.clock();
    const standing = await this.subscriptions.findStandingByEndpoint(payload.endpoint);
    if (standing?.accountId.equals(by.data)) return Result.ok({ id: standing._id.value });

    const subscribed = PushSubscription.subscribe({
      accountId: by.data,
      device: { endpoint: payload.endpoint, p256dh: payload.keys.p256dh, auth: payload.keys.auth },
      at,
    });
    if (subscribed.isFailure()) return subscribed;

    if (standing) {
      standing.replace(at);
      const ended = await this.subscriptions.save(standing);
      if (ended.isFailure()) return ended;
      this.publishDomainEvents(standing, context);
    }

    const saved = await this.subscriptions.save(subscribed.data);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(subscribed.data, context);
    return Result.ok({ id: subscribed.data._id.value });
  }
}
