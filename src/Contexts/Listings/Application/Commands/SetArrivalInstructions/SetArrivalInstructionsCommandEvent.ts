import { CommandEvent } from '@Architecture/Domain';

/** Asks for what a traveller needs to get in to be written on the listing: private to the host side and the paid stays. */
export class SetArrivalInstructionsCommandEvent extends CommandEvent<{ listingId: string; instructions: string }> {}
