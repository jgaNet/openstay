import { CommandEvent } from '@Architecture/Domain';

/** The host side sends a document for a listing's verification: its kind, its name and its bytes, as they were sent (feature 106). */
export class SendVerificationDocumentCommandEvent extends CommandEvent<{
  listingId: string;
  kind: string;
  name: string;
  bytes: Uint8Array;
}> {}
