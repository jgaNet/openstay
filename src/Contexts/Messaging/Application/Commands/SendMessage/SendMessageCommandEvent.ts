import { CommandEvent } from '@Architecture/Domain';

/** Asks to write `text` in a conversation the caller is a party to. */
export class SendMessageCommandEvent extends CommandEvent<{ conversationId: string; text: string }> {}
