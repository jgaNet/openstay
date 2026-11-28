import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a stay to be booked from a quote of the caller. `idempotencyKey` is the `Idempotency-Key` the caller sent,
 * if any: a key they already booked with answers that booking.
 */
export class BookStayCommandEvent extends CommandEvent<{ quoteId: string; idempotencyKey?: string }> {}
