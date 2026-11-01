import { ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';

import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeService } from '@Contexts/Notifications/Application/Ports/INoticeService';

/**
 * The scheduled sender. One round offers every owed notice to the outside service, concurrently, so that a notice's
 * retry comes as soon as its own attempt has ended. The service is called outside any transaction, so no write waits
 * on the network; the acceptance is recorded in a transaction of its own, which re-reads the notice first.
 *
 * A notice the service did not accept stays owed and is offered again by the next round. A notice accepted and then
 * not recorded (a crash in between) is offered again too, under the same id, which the service recognises.
 */
export class NoticeDelivery {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly service: INoticeService,
  ) {}

  async deliverOwed(context: ExecutionContext): Promise<void> {
    const owed = await this.notices.findOwed();
    await Promise.all(owed.map(notice => this.deliver(notice, context)));
  }

  private async deliver(notice: Notice, context: ExecutionContext): Promise<void> {
    const accepted = await this.service.send({
      id: notice._id.value,
      kind: notice.kind,
      hostId: notice.hostId,
      bookingId: notice.bookingId,
    });
    if (!accepted) return;

    const reaction = context.forReaction();
    await reaction.withTransaction(async () => {
      const fresh = await this.notices.findById(notice._id.value);
      if (!fresh || fresh.isAccepted) return Result.ok();

      fresh.accept();
      const saved = await this.notices.save(fresh);
      if (saved.isFailure()) return saved;
      publishDomainEvents(fresh, reaction);
      return Result.ok();
    });
  }
}
