import { DomainEvent } from '@Architecture/Domain';

/** A traveller wrote to the host side of a listing for the first time: the conversation exists. */
export class ConversationStartedEvent extends DomainEvent<{
  conversationId: string;
  listingId: string;
  travellerId: string;
}> {}

/** Someone wrote a message in a conversation. */
export class MessageSentEvent extends DomainEvent<{
  conversationId: string;
  messageId: string;
  senderId: string;
}> {}
