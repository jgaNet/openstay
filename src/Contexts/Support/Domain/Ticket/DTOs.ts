/** The status of a ticket: open until an administrator answers, answered until its account writes again, closed once it is closed. */
export type TicketStatus = 'open' | 'answered' | 'closed';

/** Every status a ticket can have, in the order the admin listing names them. */
export const TICKET_STATUSES: readonly TicketStatus[] = ['open', 'answered', 'closed'];

/** One message of a ticket: who wrote it, what it says and when. */
export interface TicketMessage {
  authorId: string;
  text: string;
  at: string;
}

/** A ticket as it is kept, with the version it was read at. */
export interface TicketSnapshot {
  id: string;
  version: number;
  accountId: string;
  subject: string;
  status: TicketStatus;
  createdAt: string;
  messages: TicketMessage[];
}
