import { CommandEvent } from '@Architecture/Domain';

export interface OpenTicketPayload {
  subject: string;
  text: string;
}

/** A signed-in account opens a ticket: its subject and its first message. */
export class OpenTicketCommandEvent extends CommandEvent<OpenTicketPayload> {}
