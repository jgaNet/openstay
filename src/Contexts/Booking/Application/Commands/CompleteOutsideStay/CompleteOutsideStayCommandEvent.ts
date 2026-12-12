import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a stay taken elsewhere to be completed with what the host says of it (the outside-stays storm): each field left out keeps what
 * the stay has, each given as null clears it.
 */
export class CompleteOutsideStayCommandEvent extends CommandEvent<{
  id: string;
  channel?: unknown;
  guestName?: unknown;
  guests?: unknown;
  amount?: unknown;
  currency?: unknown;
  notes?: unknown;
}> {}
