import { DomainEvent } from '@Architecture/Domain';

/**
 * A message was written in an account's conversation with the Port Ouvert team (ADR 133): by the account, or by an administrator as the
 * team (`fromTeam`). `senderId` is who wrote it; `sentAt` when, as an ISO 8601 instant of Port Ouvert's clock.
 */
export class TeamMessageSentEvent extends DomainEvent<{
  conversationId: string;
  messageId: string;
  accountId: string;
  senderId: string;
  fromTeam: boolean;
  sentAt: string;
}> {}

/** The account, or an administrator for the team, marked the conversation read: every message in it so far is read for that side. */
export class TeamConversationReadEvent extends DomainEvent<{
  conversationId: string;
  readerId: string;
  asTeam: boolean;
}> {}
