import { CommandEvent } from '@Architecture/Domain';

/** Asks to mark a team conversation read: for the caller's account, or for the team when an administrator asks (ADR 132). */
export class MarkTeamConversationReadCommandEvent extends CommandEvent<{ conversationId: string }> {}
