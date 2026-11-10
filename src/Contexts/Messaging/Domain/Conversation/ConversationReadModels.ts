/** A message as a screen shows it, `sentAt` a time as an ISO 8601 string. */
export interface MessageView {
  id: string;
  senderId: string;
  text: string;
  sentAt: string;
}

/** A conversation as stored; the host of its listing is Listings' fact, added by the query that answers. */
export interface ConversationRecord {
  id: string;
  listingId: string;
  travellerId: string;
  bookingId: string | null;
  messages: MessageView[];
}

/** One line of a person's list, the latest message first; `unread` counts the messages of it unread for that person. */
export interface ConversationSummaryRecord {
  id: string;
  listingId: string;
  travellerId: string;
  lastMessageAt: string;
  unread: number;
}

/** The unread messages of a person, in all the conversations they read. */
export interface UnreadMessagesView {
  total: number;
}

/** A message as the caller may see it: `masked` when contact details were held back from its text (feature 53). */
export interface ShownMessageView extends MessageView {
  masked: boolean;
}

export interface ConversationView extends Omit<ConversationRecord, 'messages'> {
  hostId: string;
  messages: ShownMessageView[];
}

export interface ConversationSummaryView extends ConversationSummaryRecord {
  hostId: string;
}
