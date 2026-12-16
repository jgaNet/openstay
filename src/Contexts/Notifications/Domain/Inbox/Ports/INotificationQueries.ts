import { NotificationsView } from '@Contexts/Notifications/Domain/Inbox/ReadModels';

/** What the inbox screen reads: an account's latest notifications, newest first, and how many are new. */
export interface INotificationQueries {
  listFor(accountId: string, limit: number): Promise<NotificationsView>;
}
