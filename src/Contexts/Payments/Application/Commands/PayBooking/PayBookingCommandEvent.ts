import { CommandEvent } from '@Architecture/Domain';

/**
 * A signed-in traveller asks to pay the total their booking owes: the payment under way at the provider is answered, or a new one is
 * opened for the total (ADR 32). Only the traveller who owes it may pay; anyone else is told there is no payment for the booking.
 */
export class PayBookingCommandEvent extends CommandEvent<{ bookingId: string }> {}
