import { CommandEvent } from '@Architecture/Domain';

/**
 * A signed-in traveller books from a quote of theirs. The key is the request's Idempotency-Key, when it sent one: a
 * second request with the same key of the same traveller answers the booking the first one made.
 */
export class BookStayCommandEvent extends CommandEvent<{ quoteId: string; idempotencyKey?: string }> {}
