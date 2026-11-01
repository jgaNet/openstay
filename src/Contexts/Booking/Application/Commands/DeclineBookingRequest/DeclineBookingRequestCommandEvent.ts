import { CommandEvent } from '@Architecture/Domain';

/** The host of a listing declines a request of its listing: its nights are released. */
export class DeclineBookingRequestCommandEvent extends CommandEvent<{ id: string }> {}
