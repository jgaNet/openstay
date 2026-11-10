import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * A message was written in a conversation, as Messaging says it to the other contexts (ADR 57). `messageId` is the id of the message
 * sent, the thing it announces: a consumer names what it tells of by that id, never by one of its own. `senderId` is who wrote it (a
 * traveller, the host, or a manager of the listing's organisation). `travellerId` and `hostId` are the two parties the conversation
 * is between: the host is the listing's host, whatever organisation the listing is in.
 */
export interface MessageSentPayload {
  messageId: string;
  conversationId: string;
  senderId: string;
  travellerId: string;
  hostId: string;
}

export class MessageSentIntegrationEvent extends IntegrationEvent<MessageSentPayload> {}
