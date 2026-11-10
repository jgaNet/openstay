import { CommandEvent } from '@Architecture/Domain';

/** Asks to write `text` to the host of a listing: the first message starts the conversation, a later one is written in it; `bookingId` names a booking it is about. */
export class StartConversationCommandEvent extends CommandEvent<{
  listingId: string;
  text: string;
  bookingId?: string | null;
}> {}
