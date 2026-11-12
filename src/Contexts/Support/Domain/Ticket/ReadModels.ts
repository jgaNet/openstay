import { TicketMessage, TicketStatus } from './DTOs';

/** A ticket as the listings show it. */
export interface TicketView {
  id: string;
  accountId: string;
  subject: string;
  status: TicketStatus;
  createdAt: string;
}

/** One ticket, as it is read on its own: with its messages, the oldest first. */
export interface TicketDetailView extends TicketView {
  messages: TicketMessage[];
}
