import { NotificationListing, NotificationPerson } from '@Contexts/Notifications/Domain/Inbox/ReadModels';

/** What a booking a notification names is about, for the account that reads it (ADR 168). */
export interface BookingSubject {
  listing: NotificationListing | null;
  person: NotificationPerson | null;
  /** The stay's first night and day of departure (YYYY-MM-DD), as the booking says them now: what an email's thread is named by. */
  stay?: { checkIn: string; checkOut: string };
}

/**
 * Who and what a conversation a message notice names is about, for the account that reads it (ADR 169): the listing it is about
 * and the other side's name, or, for a conversation with the Akoste team, the team (`team`) and, for an administrator, the account.
 */
export interface ConversationSubject {
  listing: NotificationListing | null;
  /** The other side's first name and initial for the reader (the account who wrote to the team, for an administrator), or null. */
  name: string | null;
  team: boolean;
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
  /** The conversation's listing and its other side for `readerId`, or the team's; null when it is no longer read. */
  ofConversation(conversationId: string, readerId: string, language: string): Promise<ConversationSubject | null>;
}
