import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { TicketMessage, TicketSnapshot, TicketStatus } from '@Contexts/Support/Domain/Ticket/DTOs';
import { ITicketRepository } from '@Contexts/Support/Domain/Ticket/Ports/ITicketRepository';
import { Ticket } from '@Contexts/Support/Domain/Ticket/Ticket';

import { SUPPORT_SCHEMA } from './SupportSchema';

/** One ticket row, as the database keeps it; its messages are one JSON array. */
export type TicketRow = {
  id: string;
  account_id: string;
  subject: string;
  status: TicketStatus;
  messages: string;
  created_at: string;
  version: number;
};

/** A row as the ticket it was saved as, with its version. */
export function ticketSnapshotOf(row: TicketRow): TicketSnapshot {
  return {
    id: row.id,
    version: row.version,
    accountId: row.account_id,
    subject: row.subject,
    status: row.status,
    createdAt: row.created_at,
    messages: JSON.parse(row.messages) as TicketMessage[],
  };
}

/** The tickets in the database, read as the aggregates they make and saved at the version they were read at (ADR 77). */
export class PostgresTickets implements ITicketRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('support', SUPPORT_SCHEMA);
  }

  async findById(id: string): Promise<Ticket | null> {
    const row = await this.database.get<TicketRow>('SELECT * FROM tickets WHERE id = ?', id);
    return row ? Ticket.fromSnapshot(ticketSnapshotOf(row)) : null;
  }

  async save(ticket: Ticket): Promise<IResult<undefined>> {
    const s = ticket.toSnapshot();
    const messages = JSON.stringify(s.messages);
    const changes =
      s.version === 0
        ? await this.database.run(
            `INSERT INTO tickets (id, account_id, subject, status, messages, created_at, version)
             VALUES (?, ?, ?, ?, ?, ?, 1)`,
            s.id,
            s.accountId,
            s.subject,
            s.status,
            messages,
            s.createdAt,
          )
        : await this.database.run(
            'UPDATE tickets SET status = ?, messages = ?, version = ? WHERE id = ? AND version = ?',
            s.status,
            messages,
            s.version + 1,
            s.id,
            s.version,
          );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Support', 'The ticket changed since it was read', { ticketId: s.id }),
      );
    }
    return Result.ok(undefined);
  }
}
