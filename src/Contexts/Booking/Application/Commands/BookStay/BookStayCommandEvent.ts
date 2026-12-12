import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a stay to be booked from a quote of the caller. `idempotencyKey` is the `Idempotency-Key` the caller sent,
 * if any: a key they already booked with answers that booking. `approvalId` is the person's approval of this very quote
 * (ADR 100), which a channel that requires one sends and the handler uses once; from the web, under the person's own
 * session, none is sent.
 */
export class BookStayCommandEvent extends CommandEvent<{
  quoteId: string;
  idempotencyKey?: string;
  approvalId?: string;
  /** What the traveller writes to introduce themselves to the host: asked for a free stay (the free-hosting storm). */
  introduction?: string;
  /** At an event venue, the event it is asked for: one it takes (the event-venues storm). */
  eventType?: string;
}> {}
