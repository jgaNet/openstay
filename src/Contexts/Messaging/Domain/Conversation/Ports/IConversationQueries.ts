import {
  ConversationRecord,
  ConversationSummaryRecord,
} from '@Contexts/Messaging/Domain/Conversation/ConversationReadModels';

/** The conversations as read models, for the screens. Never an aggregate. */
export interface IConversationQueries {
  /** The conversation with this id and its messages in the order sent, or `null`. */
  findRecord(id: string): Promise<ConversationRecord | null>;
  /** The conversations the traveller started, and those about the listings named, the latest message first. */
  findSummaries(travellerId: string, listingIds: string[]): Promise<ConversationSummaryRecord[]>;
}
