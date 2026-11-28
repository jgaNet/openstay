import { CommandEvent } from '@Architecture/Domain';

/** Asks to write `text` in a conversation the caller is a party to, with the uploads of the caller `attachmentIds` attached to it. */
export class SendMessageCommandEvent extends CommandEvent<{
  conversationId: string;
  text: string;
  attachmentIds?: string[];
}> {}
