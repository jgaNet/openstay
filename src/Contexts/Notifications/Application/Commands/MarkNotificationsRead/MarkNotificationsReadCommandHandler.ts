import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { NotificationInbox } from '@Contexts/Notifications/Domain/Inbox/NotificationInbox';
import { NotificationNotFound } from '@Contexts/Notifications/Domain/Inbox/NotificationInboxExceptions';
import { INoticePositions } from '@Contexts/Notifications/Domain/Inbox/Ports/INoticePositions';
import { INotificationInboxRepository } from '@Contexts/Notifications/Domain/Inbox/Ports/INotificationInboxRepository';

import { MarkNotificationsReadCommandEvent } from './MarkNotificationsReadCommandEvent';

/**
 * A signed-in account marks its notifications read up to one of them. A notice that is not one owed to it is refused; a mark before the
 * one kept changes nothing.
 */
export class MarkNotificationsReadCommandHandler extends CommandHandler<MarkNotificationsReadCommandEvent> {
  constructor(
    private readonly inboxes: INotificationInboxRepository,
    private readonly positions: INoticePositions,
  ) {
    super();
  }

  async execute({ payload }: MarkNotificationsReadCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Notifications');
    if (by.isFailure()) return by;

    const accountId = by.data.value;
    const position = await this.positions.positionOf(accountId, payload.upTo);
    if (position === null) return Result.fail(new NotificationNotFound(payload.upTo));

    const inbox = (await this.inboxes.findByAccount(accountId)) ?? NotificationInbox.openFor(accountId);
    inbox.readUpTo({ noticeId: payload.upTo, position });

    const saved = await this.inboxes.save(inbox);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(inbox, context);
    return Result.ok();
  }
}
