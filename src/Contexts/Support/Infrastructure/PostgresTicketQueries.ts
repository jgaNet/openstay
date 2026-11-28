import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { TicketStatus } from '@Contexts/Support/Domain/Ticket/DTOs';
import { ITicketQueries } from '@Contexts/Support/Domain/Ticket/Ports/ITicketQueries';
import { TicketDetailView, TicketView } from '@Contexts/Support/Domain/Ticket/ReadModels';

import { SUPPORT_SCHEMA } from './SupportSchema';
import { TicketRow, ticketSnapshotOf } from './PostgresTickets';

/** What the readers of tickets read, over the tickets table (ADR 77). */
export class PostgresTicketQueries implements ITicketQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('support', SUPPORT_SCHEMA);
  }

  async findView(id: string): Promise<TicketDetailView | null> {
    const row = await this.database.get<TicketRow>('SELECT * FROM tickets WHERE id = ?', id);
    if (!row) return null;
    const s = ticketSnapshotOf(row);
    return { ...view(s), messages: s.messages };
  }

  async listByAccount(accountId: string): Promise<TicketView[]> {
    const rows = await this.database.all<TicketRow>(
      'SELECT * FROM tickets WHERE account_id = ? ORDER BY created_at DESC, seq DESC',
      accountId,
    );
    return rows.map(row => view(ticketSnapshotOf(row)));
  }

  async countByStatus(status: TicketStatus): Promise<number> {
    const row = await this.database.get<{ n: string | number }>(
      'SELECT COUNT(*) AS n FROM tickets WHERE status = ?',
      status,
    );
    return row ? Number(row.n) : 0;
  }

  async listByStatus(status: TicketStatus | null): Promise<TicketView[]> {
    const rows =
      status === null
        ? await this.database.all<TicketRow>('SELECT * FROM tickets ORDER BY created_at, seq')
        : await this.database.all<TicketRow>('SELECT * FROM tickets WHERE status = ? ORDER BY created_at, seq', status);
    return rows.map(row => view(ticketSnapshotOf(row)));
  }
}

function view(s: {
  id: string;
  accountId: string;
  subject: string;
  status: TicketStatus;
  createdAt: string;
}): TicketView {
  return { id: s.id, accountId: s.accountId, subject: s.subject, status: s.status, createdAt: s.createdAt };
}
