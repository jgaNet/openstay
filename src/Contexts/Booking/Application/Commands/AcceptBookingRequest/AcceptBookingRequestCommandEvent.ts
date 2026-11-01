import { CommandEvent } from '@Architecture/Domain';

/** The host of a listing accepts a request of its listing: the booking is confirmed. */
export class AcceptBookingRequestCommandEvent extends CommandEvent<{ id: string }> {}
