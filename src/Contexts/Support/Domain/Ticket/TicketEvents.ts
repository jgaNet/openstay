import { DomainEvent } from '@Architecture/Domain';

import { TicketStatus } from './DTOs';

/** An account opened a ticket, with its first message. */
export class TicketOpenedEvent extends DomainEvent<{
  ticketId: string;
  accountId: string;
  at: string;
}> {}

/** A message was written on a ticket by its account or an administrator; the ticket is now in `status`. */
export class TicketMessageWrittenEvent extends DomainEvent<{
  ticketId: string;
  accountId: string;
  authorId: string;
  status: TicketStatus;
  at: string;
}> {}

/** A ticket was closed, by its account or an administrator. Closing a closed ticket records nothing. */
export class TicketClosedEvent extends DomainEvent<{
  ticketId: string;
  accountId: string;
  by: string;
  at: string;
}> {}
