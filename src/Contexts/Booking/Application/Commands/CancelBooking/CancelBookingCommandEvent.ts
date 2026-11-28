import { CommandEvent } from '@Architecture/Domain';

/** Asks for a confirmed booking to be cancelled: by the traveller who made it, or the host of its listing, once only. */
export class CancelBookingCommandEvent extends CommandEvent<{ bookingId: string }> {}
