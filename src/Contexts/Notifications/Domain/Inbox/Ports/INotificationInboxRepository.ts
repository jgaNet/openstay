import { IResult } from '@Architecture/Domain';

import { NotificationInbox } from '@Contexts/Notifications/Domain/Inbox/NotificationInbox';

/** The inboxes in storage, one per account; an account with none has read nothing. Saved only at the version it was read at. */
export interface INotificationInboxRepository {
  findByAccount(accountId: string): Promise<NotificationInbox | null>;
  save(inbox: NotificationInbox): Promise<IResult<undefined>>;
}
