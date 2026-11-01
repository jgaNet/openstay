import { CommandEvent } from '@Architecture/Domain';

/** The listing's host accepts a request still waiting: the booking is confirmed. */
export class AcceptBookingRequestCommandEvent extends CommandEvent<{ bookingId: string }> {}
