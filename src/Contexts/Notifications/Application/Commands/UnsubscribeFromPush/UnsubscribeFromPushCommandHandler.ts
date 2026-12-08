import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPushSubscriptionRepository } from '@Contexts/Notifications/Domain/PushSubscription/Ports/IPushSubscriptionRepository';

import { UnsubscribeFromPushCommandEvent } from './UnsubscribeFromPushCommandEvent';

/** Ends a subscription of the caller's: the aggregate refuses anyone else's; one that has ended is answered the same. */
export class UnsubscribeFromPushCommandHandler extends CommandHandler<UnsubscribeFromPushCommandEvent> {
  constructor(
    private readonly subscriptions: IPushSubscriptionRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: UnsubscribeFromPushCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Notifications');
    if (by.isFailure()) return by;

    const subscription = await this.subscriptions.findById(payload.subscriptionId);
    if (!subscription) {
      return Result.fail(
        new NotFoundException('Notifications', 'No such push subscription', {
          subscriptionId: payload.subscriptionId,
        }),
      );
    }

    const ended = subscription.unsubscribe({ by: by.data, at: this.clock() });
    if (ended.isFailure()) return ended;

    const saved = await this.subscriptions.save(subscription);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(subscription, context);
    return Result.ok();
  }
}
