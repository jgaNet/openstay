import { NoticePreferencesView } from '@Contexts/Notifications/Domain/Preferences/ReadModels';

/** What the readers of notice preferences read: an account's values, or null when it has never changed any (the defaults apply). */
export interface INoticePreferenceQueries {
  findByAccount(accountId: string): Promise<NoticePreferencesView | null>;
}
