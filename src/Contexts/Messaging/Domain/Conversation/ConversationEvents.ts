import { DomainEvent } from '@Architecture/Domain';

/** A traveller wrote to the host side of a listing for the first time: the conversation exists. */
export class ConversationStartedEvent extends DomainEvent<{
  conversationId: string;
  listingId: string;
  travellerId: string;
}> {}

/** A reader marked the conversation read: every message in it so far is read for them. */
export class ConversationReadEvent extends DomainEvent<{
  conversationId: string;
  readerId: string;
}> {}

/** Someone wrote a message in a conversation. */
export class MessageSentEvent extends DomainEvent<{
  conversationId: string;
  messageId: string;
  senderId: string;
}> {}
