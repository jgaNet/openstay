import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to be booked `instant` or on `request`. A mode it does not hold is refused by the domain. */
export class SetBookingModeCommandEvent extends CommandEvent<{ listingId: string; mode: string }> {}
