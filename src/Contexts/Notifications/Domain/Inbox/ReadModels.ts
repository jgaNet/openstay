/** The listing a notification is about, as the inbox shows it (ADR 166): its title, and the address of its cover, or null. */
export interface NotificationListing {
  id: string;
  title: string;
  photo: string | null;
}

/**
 * The other side of the booking a notification is about, for the account that reads it (ADR 166): its traveller for the host, its
 * host for the traveller, by the first name and the initial of the last name of their passport.
 */
export interface NotificationPerson {
  name: string;
  role: 'traveller' | 'host';
}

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
  /** The booking the notice names, or null. */
  bookingId: string | null;
  /** The listing the notice names, or null: a notice about a booking names its booking, and the listing is read from it. */
  listingId: string | null;
  /** The listing it is about, read when the inbox is read; null when it names none, or the listing is no longer read. */
  listing: NotificationListing | null;
  /** The other side of the booking it is about, for its reader; null when there is none, or it has no name yet. */
  person: NotificationPerson | null;
}

/** A notification as the inbox's store lists it, before what it is about is read: with the language it was owed in. */
export type ListedNotification = Omit<NotificationView, 'listing' | 'person'> & { language: string };

/** An account's notifications, newest first, with how many of them are new. */
export interface NotificationsView {
  unread: number;
  notifications: NotificationView[];
}

/** An account's notifications as the inbox's store lists them, newest first, with how many of them are new. */
export interface ListedNotifications {
  unread: number;
  notifications: ListedNotification[];
}
