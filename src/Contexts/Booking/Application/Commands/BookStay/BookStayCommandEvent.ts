import { CommandEvent } from '@Architecture/Domain';

/** A traveller books the stay of a quote of theirs; the same key sent again answers the same booking. */
export class BookStayCommandEvent extends CommandEvent<{ quoteId: string; idempotencyKey?: string }> {}
