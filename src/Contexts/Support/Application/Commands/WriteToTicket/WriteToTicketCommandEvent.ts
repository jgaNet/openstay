import { CommandEvent } from '@Architecture/Domain';

export interface WriteToTicketPayload {
  ticketId: string;
  text: string;
}

/** The ticket's account or an administrator writes a message on the ticket. */
export class WriteToTicketCommandEvent extends CommandEvent<WriteToTicketPayload> {}
