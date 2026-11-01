import { CommandEvent } from '@Architecture/Domain';

/** The host sets how the listing is booked: `instant` or `request`. */
export class SetBookingModeCommandEvent extends CommandEvent<{ listingId: string; mode: string }> {}
