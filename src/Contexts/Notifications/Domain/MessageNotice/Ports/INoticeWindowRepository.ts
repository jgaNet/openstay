import { IResult } from '@Architecture/Domain';

import { NoticeWindow } from '@Contexts/Notifications/Domain/MessageNotice/NoticeWindow';

/**
 * The windows in storage. `findFor` answers the window an account has in a conversation, the one fact about the collection
 * the rule of the window needs; a window is saved only at the version it was read at (a conflict otherwise).
 */
export interface INoticeWindowRepository {
  findFor(accountId: string, conversationId: string): Promise<NoticeWindow | null>;
  save(window: NoticeWindow): Promise<IResult<undefined>>;
}
