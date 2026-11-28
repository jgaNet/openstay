import { CommandEvent } from '@Architecture/Domain';

export interface CloseTicketPayload {
  ticketId: string;
}

/** The ticket's account or an administrator closes the ticket. */
export class CloseTicketCommandEvent extends CommandEvent<CloseTicketPayload> {}
