import { ListedNotifications } from '@Contexts/Notifications/Domain/Inbox/ReadModels';

/**
 * What the inbox screen reads: an account's latest notifications, newest first, and how many are new; each with the booking or the
 * listing it names and the language it was owed in, from which what it is about is read (ADR 166).
 */
export interface INotificationQueries {
  listFor(accountId: string, limit: number): Promise<ListedNotifications>;
}
