import { ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { IPushSubscriptionRepository } from '@Contexts/Notifications/Domain/PushSubscription/Ports/IPushSubscriptionRepository';
import { INoticePush } from '@Contexts/Notifications/Application/Ports/INoticePush';
import { INoticeService } from '@Contexts/Notifications/Application/Ports/INoticeService';

/** The push channel beside the email, with the subscriptions it ends when their devices no longer answer (ADR 129). */
export interface NoticePushing {
  channel: INoticePush;
  subscriptions: IPushSubscriptionRepository;
}

/**
 * The scheduled sender. One round offers every owed notice to the outside service, concurrently, so that a notice's
 * retry comes as soon as its own attempt has ended. The service is called outside any transaction, so no write waits
 * on the network; the acceptance is recorded in a transaction of its own, which re-reads the notice first.
 *
 * A notice the service did not accept stays owed and is offered again by the next round. A notice accepted and then
 * not recorded (a crash in between) is offered again too, under the same id, which the service recognises.
 *
 * With `pushing`, the round that records a notice's acceptance also pushes it to its recipient's devices, once (ADR 129): a notice
 * is pushed after its email is accepted, so it is pushed only when it is owed, and a kind its account turned off is owed nothing,
 * by email or by push. The devices the push service says no longer answer have their subscriptions ended.
 */
export class NoticeDelivery {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly service: INoticeService,
    private readonly clock: Clock,
    private readonly pushing?: NoticePushing,
  ) {}

  async deliverOwed(context: ExecutionContext): Promise<void> {
    const owed = await this.notices.findOwed();
    await Promise.all(owed.map(notice => this.deliver(notice, context)));
  }

  private async deliver(notice: Notice, context: ExecutionContext): Promise<void> {
    const sent = { id: notice._id.value, ...notice.body };
    const accepted = await this.service.send(sent);
    if (!accepted) return;

    let recorded = false;
    const reaction = context.forReaction();
    await reaction.withTransaction(async () => {
      recorded = false;
      const fresh = await this.notices.findById(notice._id.value);
      if (!fresh || fresh.isAccepted) return Result.ok();

      fresh.accept(this.clock());
      const saved = await this.notices.save(fresh);
      if (saved.isFailure()) return saved;
      publishDomainEvents(fresh, reaction);
      recorded = true;
      return Result.ok();
    });

    if (recorded && this.pushing) await this.push(sent, context, this.pushing);
  }

  private async push(
    sent: Parameters<INoticePush['push']>[0],
    context: ExecutionContext,
    { channel, subscriptions }: NoticePushing,
  ): Promise<void> {
    const { expired } = await channel.push(sent);
    for (const id of expired) {
      const reaction = context.forReaction();
      await reaction.withTransaction(async () => {
        const subscription = await subscriptions.findById(id);
        if (!subscription || !subscription.stands) return Result.ok();
        subscription.expire(this.clock());
        const saved = await subscriptions.save(subscription);
        if (saved.isFailure()) return saved;
        publishDomainEvents(subscription, reaction);
        return Result.ok();
      });
    }
  }
}
