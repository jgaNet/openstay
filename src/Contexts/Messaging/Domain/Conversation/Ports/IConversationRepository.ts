import { IResult } from '@Architecture/Domain';

import { Conversation } from '@Contexts/Messaging/Domain/Conversation/Conversation';

/**
 * The conversations, as aggregates: read when a command runs and saved with the version it was read at. There is one per
 * traveller and listing: a first save that meets the other writer's is a conflict, and the handler re-reads and writes in it.
 */
export interface IConversationRepository {
  findById(id: string): Promise<Conversation | null>;
  findByTravellerAndListing(travellerId: string, listingId: string): Promise<Conversation | null>;
  /** The conversation the message with this id was written in, or `null`. */
  findByMessageId(messageId: string): Promise<Conversation | null>;
  /** Stores the conversation at the version it was read at plus one; a save the version, or the other writer's first save, refuses is a conflict. */
  save(conversation: Conversation): Promise<IResult<undefined>>;
}
