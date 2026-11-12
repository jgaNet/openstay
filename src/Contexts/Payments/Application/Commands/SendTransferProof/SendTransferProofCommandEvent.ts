import { CommandEvent } from '@Architecture/Domain';

/** The booking's traveller sends a file as proof of a direct transfer: its name and its bytes, as they were sent (feature 73). */
export class SendTransferProofCommandEvent extends CommandEvent<{
  bookingId: string;
  name: string;
  bytes: Uint8Array;
}> {}
