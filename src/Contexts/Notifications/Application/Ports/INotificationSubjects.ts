import { NotificationListing, NotificationPerson } from '@Contexts/Notifications/Domain/Inbox/ReadModels';

/** What a booking a notification names is about, for the account that reads it (ADR 168). */
export interface BookingSubject {
  listing: NotificationListing | null;
  person: NotificationPerson | null;
}

/**
 * What a notification is about, asked when the inbox is read (ADR 168): the listing, with its title in the notice's language and its
 * cover, and the other side of a booking for its reader. Notifications owns the question; the answer is read from Booking's,
 * Listings' and Accounts' read models, and nothing of it is kept.
 */
export interface INotificationSubjects {
  /** The booking's listing and its other side for `readerId`; null when the booking is no longer read. */
  ofBooking(bookingId: string, readerId: string, language: string): Promise<BookingSubject | null>;
  /** The listing, or null when it is no longer read. */
  ofListing(listingId: string, language: string): Promise<NotificationListing | null>;
}
