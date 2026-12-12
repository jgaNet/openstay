import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a stay taken elsewhere to be recorded by hand at a listing, from `from` up to the night before `to`, with what the host says of
 * it, every field optional (the outside-stays storm).
 */
export class RecordOutsideStayCommandEvent extends CommandEvent<{
  listingId: string;
  from: string;
  to: string;
  channel?: unknown;
  guestName?: unknown;
  guests?: unknown;
  amount?: unknown;
  currency?: unknown;
  notes?: unknown;
}> {}
