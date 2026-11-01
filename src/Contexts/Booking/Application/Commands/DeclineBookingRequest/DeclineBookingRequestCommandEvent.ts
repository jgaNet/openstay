import { CommandEvent } from '@Architecture/Domain';

/** Asks for a request waiting for its host to be declined: the host of its listing, while it has not expired. */
export class DeclineBookingRequestCommandEvent extends CommandEvent<{ bookingId: string }> {}
