import { IResult } from '@Architecture/Domain';

import { Ticket } from '@Contexts/Support/Domain/Ticket/Ticket';

/**
 * Loads and saves tickets. It never hands out an identity; a ticket's id is born when the ticket is opened.
 */
export interface ITicketRepository {
  findById(id: string): Promise<Ticket | null>;
  /** Saves the ticket at the version it was read at; a ticket changed since is a ConcurrencyConflict. */
  save(ticket: Ticket): Promise<IResult<undefined>>;
}
