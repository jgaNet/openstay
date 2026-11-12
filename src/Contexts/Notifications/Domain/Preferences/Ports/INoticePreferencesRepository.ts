import { IResult } from '@Architecture/Domain';

import { NoticePreferences } from '@Contexts/Notifications/Domain/Preferences/NoticePreferences';

/**
 * The notice preferences in storage, one per account. `findByAccount` answers the one fact about the collection the rules need;
 * an account with none has the defaults. Saved only at the version it was read at (a conflict otherwise).
 */
export interface INoticePreferencesRepository {
  findByAccount(accountId: string): Promise<NoticePreferences | null>;
  save(preferences: NoticePreferences): Promise<IResult<undefined>>;
}
