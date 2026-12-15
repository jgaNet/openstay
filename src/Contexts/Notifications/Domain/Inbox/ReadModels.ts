/** One notification as a screen lists it: what happened, in the account's language, and the page where it acts on it. */
export interface NotificationView {
  id: string;
  kind: string;
  title: string;
  body: string;
  /** The page of the site, from its root (`/request/#…`, `/en/host/`). */
  url: string;
  /** When it was delivered, or null while it is still being sent. */
  at: string | null;
  unread: boolean;
}

/** An account's notifications, newest first, with how many of them are new. */
export interface NotificationsView {
  unread: number;
  notifications: NotificationView[];
}
