import { CommandEvent } from '@Architecture/Domain';

export interface BookStayPayload {
  quoteId: string;
  /** The `Idempotency-Key` the traveller sent, or null: the same key of the same traveller answers the booking it made. */
  idempotencyKey: string | null;
}

/** A signed-in traveller books from one of their quotes. Answers the new booking's id as the operation's result. */
export class BookStayCommandEvent extends CommandEvent<BookStayPayload> {}
