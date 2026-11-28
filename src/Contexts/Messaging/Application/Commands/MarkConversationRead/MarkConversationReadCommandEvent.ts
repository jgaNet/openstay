import { CommandEvent } from '@Architecture/Domain';

/** Asks to mark a conversation the caller reads as read by the caller: every message in it so far is read for them. */
export class MarkConversationReadCommandEvent extends CommandEvent<{ conversationId: string }> {}
