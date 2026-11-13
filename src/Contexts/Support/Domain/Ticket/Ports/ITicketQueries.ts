import { TicketStatus } from '@Contexts/Support/Domain/Ticket/DTOs';
import { TicketDetailView, TicketView } from '@Contexts/Support/Domain/Ticket/ReadModels';

/** What the readers of tickets read: one ticket, an account's tickets, and the tickets of a status (or of all of them). */
export interface ITicketQueries {
  findView(id: string): Promise<TicketDetailView | null>;
  /** The account's tickets, the most recently opened first. */
  listByAccount(accountId: string): Promise<TicketView[]>;
  /** The tickets of `status`, or of every status when it is null, the oldest first. */
  listByStatus(status: TicketStatus | null): Promise<TicketView[]>;
  /** How many tickets are of `status` (feature 99). */
  countByStatus(status: TicketStatus): Promise<number>;
}
