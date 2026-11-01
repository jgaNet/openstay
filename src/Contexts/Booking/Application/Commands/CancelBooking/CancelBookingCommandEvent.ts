import { CommandEvent } from '@Architecture/Domain';

/** The traveller who made a confirmed booking, or its listing's host, cancels it: what is owed back is recorded. */
export class CancelBookingCommandEvent extends CommandEvent<{ id: string }> {}
