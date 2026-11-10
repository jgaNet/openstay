import {
  AttachmentRecord,
  ConversationRecord,
  ConversationSummaryRecord,
} from '@Contexts/Messaging/Domain/Conversation/ConversationReadModels';

/** The conversations as read models, for the screens. Never an aggregate. */
export interface IConversationQueries {
  /** The conversation with this id and its messages in the order sent, or `null`. */
  findRecord(id: string): Promise<ConversationRecord | null>;
  /**
   * The conversations the reader started, and those about the listings named, the latest message first, each with the count of its
   * messages unread for the reader: those after the reader's last read one, and not those the reader sent.
   */
  findSummaries(reader: string, listingIds: string[]): Promise<ConversationSummaryRecord[]>;
  /** The ids of the messages of the conversation that the reader reported: left out of what they read. */
  findReportedMessageIds(conversationId: string, reader: string): Promise<string[]>;
  /** The upload with this id, with the conversation it belongs to and that conversation's parties, or `null`. */
  findAttachmentRecord(id: string): Promise<AttachmentRecord | null>;
}
