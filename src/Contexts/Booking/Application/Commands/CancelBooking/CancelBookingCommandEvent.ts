import { CommandEvent } from '@Architecture/Domain';

/** Its traveller or its listing's host cancels a confirmed booking: what is refundable is owed back, its nights are free. */
export class CancelBookingCommandEvent extends CommandEvent<{ bookingId: string }> {}
