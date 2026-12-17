import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's local tips to be written on the listing: private to the host side and the paid stays, as the arrival instructions. */
export class SetLocalTipsCommandEvent extends CommandEvent<{ listingId: string; tips: string }> {}
