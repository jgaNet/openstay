import { DomainEvent } from '@Architecture/Domain';

/**
 * A traveller wrote to the host side of a listing for the first time: the conversation exists. `hostId` is the listing's host, `text`
 * the first message as written and `startedAt` when it was sent (feature 68).
 */
export class ConversationStartedEvent extends DomainEvent<{
  conversationId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  text: string;
  startedAt: string;
}> {}

/** A reader marked the conversation read: every message in it so far is read for them. */
export class ConversationReadEvent extends DomainEvent<{
  conversationId: string;
  readerId: string;
}> {}

/** Someone uploaded a file to a conversation; it is not attached to a message until one of them sends it. */
export class AttachmentUploadedEvent extends DomainEvent<{
  conversationId: string;
  attachmentId: string;
  uploaderId: string;
}> {}

/** Someone wrote a message in a conversation; `travellerId` and `hostId` are the two parties it is between (ADR 57). */
export class MessageSentEvent extends DomainEvent<{
  conversationId: string;
  messageId: string;
  senderId: string;
  travellerId: string;
  hostId: string;
}> {}

/** A message of a conversation was hidden from both parties, because a report of it was upheld: no one reads it from then on. */
export class MessageHiddenEvent extends DomainEvent<{
  conversationId: string;
  messageId: string;
}> {}

/** A message hidden by an upheld report is shown again to both parties: the decision was reversed on appeal (ADR 154). */
export class MessageShownAgainEvent extends DomainEvent<{
  conversationId: string;
  messageId: string;
}> {}

/** Someone reported a message of a conversation; the report has its own id, born here (ADR 58). */
export class MessageReportedEvent extends DomainEvent<{
  reportId: string;
  conversationId: string;
  messageId: string;
  senderId: string;
  reporterId: string;
  reason: string;
  reportedAt: string;
}> {}
