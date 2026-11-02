import { CommandEvent } from '@Architecture/Domain';

/** A host, or a manager of the listing's organisation, refunds a booking: an amount in cents, and why. */
export class RefundBookingCommandEvent extends CommandEvent<{ id: string; amount: number; reason: string }> {}
