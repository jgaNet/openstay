import { CommandEvent } from '@Architecture/Domain';

/** Asks for a request waiting for its host to be accepted: the host of its listing, while it has not expired. */
export class AcceptBookingRequestCommandEvent extends CommandEvent<{ bookingId: string }> {}
