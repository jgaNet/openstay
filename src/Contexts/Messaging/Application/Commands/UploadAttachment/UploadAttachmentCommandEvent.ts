import { CommandEvent } from '@Architecture/Domain';

/** Asks to upload a file to a conversation the caller writes in: its name and its bytes, as they were sent. */
export class UploadAttachmentCommandEvent extends CommandEvent<{
  conversationId: string;
  name: string;
  bytes: Uint8Array;
}> {}
