import { randomUUID } from 'node:crypto';
import { clockIso } from '../clock';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { isText } from '../claims/claims';
import { inTransaction } from '../transactions';

/** The longest subject of a ticket, in characters. */
export const MAX_SUPPORT_SUBJECT = 200;

/** The longest text of a ticket's message, in characters. */
export const MAX_SUPPORT_TEXT = 2000;

/** Where a ticket is: waiting for its account (`open`), answered by an administrator, or `closed`. */
export const SUPPORT_STATUSES = ['open', 'answered', 'closed'] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

/** A message of a ticket: who wrote it, what it says, and when. */
export interface SupportMessage {
  authorId: string;
  text: string;
  at: string;
}

/** A ticket as the API answers it, with its messages the oldest first. */
export interface SupportTicket {
  id: string;
  accountId: string;
  subject: string;
  status: SupportStatus;
  createdAt: string;
  messages: SupportMessage[];
}

/** A ticket as the lists show it, without its messages. */
export interface SupportTicketSummary {
  id: string;
  accountId: string;
  subject: string;
  status: SupportStatus;
  createdAt: string;
}

/** The ticket's row as the database keeps it. */
interface TicketRow {
  id: string;
  account_id: string;
  subject: string;
  status: SupportStatus;
  created_at: string;
}

/** Refused when the ticket is not one its caller may read: the same answer as one that does not exist. */
const NO_TICKET = 'there is no such ticket';

/**
 * Support tickets (request 74). Any signed-in account opens a ticket with a subject and its first message, and its account and the
 * administrators write messages in it and close it. A ticket is read by its account and by the administrators; to anyone else it does
 * not exist. Its status follows whoever wrote last: a message of an administrator answers it, a message of its account opens it again,
 * and a message on a closed ticket reopens it the same way. Answering and closing are not decisions, so they leave no audit entry.
 *
 * A read stores nothing: a ticket's status is what its last write stored.
 */
export class Support {
  constructor(private readonly database: Database) {}

  /**
   * Opens a ticket of `accountId` with its subject and first message, and answers its id. The subject is 1 to 200 characters and the
   * text 1 to 2,000, neither only spaces (400). The ticket is `open`, and its text is its first message.
   */
  async open(accountId: string, input: { subject: string; text: string }): Promise<string> {
    checkSubject(input.subject);
    checkText(input.text);
    return inTransaction(this.database, async () => {
      const id = randomUUID();
      const now = clockIso();
      await this.database
        .prepare('INSERT INTO support_tickets (id, account_id, subject, status, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, accountId, input.subject, 'open', now);
      await this.append(id, accountId, input.text, now);
      return id;
    });
  }

  /**
   * Writes a message in a ticket as `callerId`, and answers the message's id. The ticket must be visible to the caller (404). A
   * message of its account makes the ticket `open`; a message of an administrator makes it `answered`. A message on a closed ticket
   * reopens it the same way. The text is 1 to 2,000 characters, not only spaces (400).
   */
  async write(ticketId: string, callerId: string, isAdministrator: boolean, text: string): Promise<string> {
    return inTransaction(this.database, async () => {
      const row = await this.visible(ticketId, callerId, isAdministrator);
      checkText(text);
      const now = clockIso();
      const messageId = await this.append(ticketId, callerId, text, now);
      const status: SupportStatus = callerId === row.account_id ? 'open' : 'answered';
      await this.setStatus(ticketId, status);
      return messageId;
    });
  }

  /**
   * Closes a ticket as `callerId`. The ticket must be visible to the caller (404). Closing a closed ticket changes nothing.
   */
  async close(ticketId: string, callerId: string, isAdministrator: boolean): Promise<void> {
    return inTransaction(this.database, async () => {
      const row = await this.visible(ticketId, callerId, isAdministrator);
      if (row.status !== 'closed') {
        await this.setStatus(ticketId, 'closed');
      }
    });
  }

  /** A ticket with its messages, the oldest first, as `callerId` may read it (404 when it may not). */
  async get(ticketId: string, callerId: string, isAdministrator: boolean): Promise<SupportTicket> {
    const row = await this.visible(ticketId, callerId, isAdministrator);
    const messages = (await this.database
      .prepare('SELECT author_id, text, at FROM support_messages WHERE ticket_id = ? ORDER BY seq')
      .all(ticketId)) as { author_id: string; text: string; at: string }[];
    return {
      id: row.id,
      accountId: row.account_id,
      subject: row.subject,
      status: row.status,
      createdAt: row.created_at,
      messages: messages.map(message => ({ authorId: message.author_id, text: message.text, at: message.at })),
    };
  }

  /** The tickets of `accountId`, the most recently opened first. */
  async mine(accountId: string): Promise<SupportTicketSummary[]> {
    const rows = (await this.database
      .prepare('SELECT * FROM support_tickets WHERE account_id = ? ORDER BY created_at DESC, seq DESC')
      .all(accountId)) as TicketRow[];
    return rows.map(summary);
  }

  /** Every ticket, or those of one `status`, the oldest first. */
  async list(status?: SupportStatus): Promise<SupportTicketSummary[]> {
    const rows =
      status === undefined
        ? ((await this.database.prepare('SELECT * FROM support_tickets ORDER BY created_at, seq').all()) as TicketRow[])
        : ((await this.database
            .prepare('SELECT * FROM support_tickets WHERE status = ? ORDER BY created_at, seq')
            .all(status)) as TicketRow[]);
    return rows.map(summary);
  }

  /** The ticket as `callerId` may read it: its account, or an administrator. Anyone else gets a 404. */
  private async visible(ticketId: string, callerId: string, isAdministrator: boolean): Promise<TicketRow> {
    const row = (await this.database.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketId)) as
      TicketRow | undefined;
    if (row === undefined || (row.account_id !== callerId && !isAdministrator)) {
      throw new Refusal(404, NO_TICKET);
    }
    return row;
  }

  private async setStatus(ticketId: string, status: SupportStatus): Promise<void> {
    await this.database.prepare('UPDATE support_tickets SET status = ? WHERE id = ?').run(status, ticketId);
  }

  private async append(ticketId: string, authorId: string, text: string, at: string): Promise<string> {
    const id = randomUUID();
    await this.database
      .prepare('INSERT INTO support_messages (id, ticket_id, author_id, text, at) VALUES (?, ?, ?, ?, ?)')
      .run(id, ticketId, authorId, text, at);
    return id;
  }
}

function checkSubject(subject: string): void {
  if (!isText(subject, MAX_SUPPORT_SUBJECT)) {
    throw new Refusal(400, 'a subject is 1 to 200 characters, not only spaces');
  }
}

function checkText(text: string): void {
  if (!isText(text, MAX_SUPPORT_TEXT)) {
    throw new Refusal(400, 'a text is 1 to 2,000 characters, not only spaces');
  }
}

function summary(row: TicketRow): SupportTicketSummary {
  return {
    id: row.id,
    accountId: row.account_id,
    subject: row.subject,
    status: row.status,
    createdAt: row.created_at,
  };
}
