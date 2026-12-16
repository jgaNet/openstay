import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Conversation } from '@Contexts/Messaging/Domain/Conversation/Conversation';
import { IConversationRepository } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationRepository';

/**
 * The conversations in the `messaging` schema. A traveller has one conversation about a listing: the key on (traveller, listing)
 * is what makes two first messages sent at once, to two servers on the same database, one conversation. `seq` is the order the
 * messages were written in; a message is never changed.
 */
export const MESSAGING_SCHEMA = `
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT NOT NULL PRIMARY KEY,
    listing_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    booking_id TEXT,
    last_message_at TEXT NOT NULL,
    version INTEGER NOT NULL,
    UNIQUE (traveller_id, listing_id)
  );
  CREATE INDEX IF NOT EXISTS conversations_by_listing ON conversations (listing_id);
  CREATE TABLE IF NOT EXISTS conversation_messages (
    seq BIGSERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    conversation_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    text TEXT NOT NULL,
    sent_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS conversation_messages_by_conversation ON conversation_messages (conversation_id, seq);
  CREATE TABLE IF NOT EXISTS conversation_reads (
    conversation_id TEXT NOT NULL,
    reader_id TEXT NOT NULL,
    read_through_id TEXT NOT NULL,
    PRIMARY KEY (conversation_id, reader_id)
  );
  CREATE TABLE IF NOT EXISTS conversation_attachments (
    seq BIGSERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    conversation_id TEXT NOT NULL,
    uploader_id TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    size INTEGER NOT NULL,
    message_id TEXT
  );
  CREATE INDEX IF NOT EXISTS conversation_attachments_by_conversation ON conversation_attachments (conversation_id, seq);
  CREATE TABLE IF NOT EXISTS conversation_message_reports (
    id TEXT NOT NULL PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    reporter_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    reported_at TEXT NOT NULL,
    UNIQUE (message_id, reporter_id)
  );
  CREATE INDEX IF NOT EXISTS conversation_message_reports_by_conversation ON conversation_message_reports (conversation_id);
  CREATE TABLE IF NOT EXISTS conversation_hidden_messages (
    message_id TEXT NOT NULL PRIMARY KEY,
    conversation_id TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS conversation_hidden_messages_by_conversation ON conversation_hidden_messages (conversation_id);
`;

export type ConversationRow = {
  id: string;
  listing_id: string;
  traveller_id: string;
  booking_id: string | null;
  last_message_at: string;
  version: number;
};

export type MessageRow = { id: string; sender_id: string; text: string; sent_at: string };

export type ReadRow = { reader_id: string; read_through_id: string };

export type ReportRow = { id: string; message_id: string; reporter_id: string; reason: string; reported_at: string };

export type AttachmentRow = {
  id: string;
  uploader_id: string;
  name: string;
  type: string;
  size: number;
  message_id: string | null;
};

/**
 * The conversations, read and saved as aggregates. The version is the optimistic-concurrency check: a conversation read at version
 * n is stored at n + 1 only if its row is still at n. A first save that meets the row of the other writer is a conflict too, and the
 * handler runs again on the conversation that writer made.
 */
export class PostgresConversations implements IConversationRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('messaging', MESSAGING_SCHEMA);
  }

  async findById(id: string): Promise<Conversation | null> {
    return this.#load(await this.database.get<ConversationRow>('SELECT * FROM conversations WHERE id = ?', id));
  }

  async findByTravellerAndListing(travellerId: string, listingId: string): Promise<Conversation | null> {
    return this.#load(
      await this.database.get<ConversationRow>(
        'SELECT * FROM conversations WHERE traveller_id = ? AND listing_id = ?',
        travellerId,
        listingId,
      ),
    );
  }

  async findByMessageId(messageId: string): Promise<Conversation | null> {
    return this.#load(
      await this.database.get<ConversationRow>(
        'SELECT c.* FROM conversations c JOIN conversation_messages m ON m.conversation_id = c.id WHERE m.id = ?',
        messageId,
      ),
    );
  }

  async save(conversation: Conversation): Promise<IResult<undefined>> {
    const s = conversation.toSnapshot();
    const lastMessageAt = s.messages.reduce((latest, each) => (each.sentAt > latest ? each.sentAt : latest), '');

    if (conversation.version === 0) {
      const inserted = await this.database.run(
        'INSERT INTO conversations (id, listing_id, traveller_id, booking_id, last_message_at, version) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
        s.id,
        s.listingId,
        s.travellerId,
        s.bookingId,
        lastMessageAt,
        1,
      );
      if (inserted === 0) return conflict(s.listingId);
    } else {
      const changes = await this.database.run(
        'UPDATE conversations SET booking_id = ?, last_message_at = ?, version = ? WHERE id = ? AND version = ?',
        s.bookingId,
        lastMessageAt,
        conversation.version + 1,
        s.id,
        conversation.version,
      );
      if (changes === 0) return conflict(s.listingId);
    }

    // The messages already stored stay as they are; the ones after them are written, in the order they were sent.
    const stored = await this.database.get<{ count: string | number }>(
      'SELECT COUNT(*) AS count FROM conversation_messages WHERE conversation_id = ?',
      s.id,
    );
    for (const each of s.messages.slice(Number(stored?.count ?? 0))) {
      await this.database.run(
        'INSERT INTO conversation_messages (id, conversation_id, sender_id, text, sent_at) VALUES (?, ?, ?, ?, ?)',
        each.id,
        s.id,
        each.senderId,
        each.text,
        each.sentAt,
      );
    }

    // Each reader's last read message is stored with the conversation: the version check above has passed, so these are the reads
    // the aggregate was read with, plus the one it just made.
    for (const each of s.reads) {
      await this.database.run(
        'INSERT INTO conversation_reads (conversation_id, reader_id, read_through_id) VALUES (?, ?, ?) ON CONFLICT (conversation_id, reader_id) DO UPDATE SET read_through_id = excluded.read_through_id',
        s.id,
        each.readerId,
        each.messageId,
      );
    }
    // The uploads are stored with the conversation too: a new one, and the message each is now attached to.
    for (const each of s.attachments ?? []) {
      await this.database.run(
        'INSERT INTO conversation_attachments (id, conversation_id, uploader_id, name, type, size, message_id) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET message_id = excluded.message_id',
        each.id,
        s.id,
        each.uploaderId,
        each.name,
        each.type,
        each.size,
        each.messageId,
      );
    }
    // A report is stored with the conversation; the unique (message, reporter) refuses a second one a concurrent writer made.
    for (const each of s.reports ?? []) {
      await this.database.run(
        'INSERT INTO conversation_message_reports (id, conversation_id, message_id, reporter_id, reason, reported_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
        each.id,
        s.id,
        each.messageId,
        each.reporterId,
        each.reason,
        each.reportedAt,
      );
    }
    // A message hidden by an upheld report is stored once: the primary key on the message refuses a second hiding. One shown again,
    // its decision reversed on appeal (ADR 154), is hidden no more.
    const hiddenIds = s.hiddenMessageIds ?? [];
    await this.database.run(
      `DELETE FROM conversation_hidden_messages WHERE conversation_id = ?${hiddenIds.length ? ` AND message_id NOT IN (${hiddenIds.map(() => '?').join(', ')})` : ''}`,
      s.id,
      ...hiddenIds,
    );
    for (const messageId of hiddenIds) {
      await this.database.run(
        'INSERT INTO conversation_hidden_messages (message_id, conversation_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
        messageId,
        s.id,
      );
    }
    return Result.ok();
  }

  async #load(row: ConversationRow | undefined): Promise<Conversation | null> {
    if (!row) return null;
    const messages = await this.database.all<MessageRow>(
      'SELECT id, sender_id, text, sent_at FROM conversation_messages WHERE conversation_id = ? ORDER BY seq',
      row.id,
    );
    const reads = await this.database.all<ReadRow>(
      'SELECT reader_id, read_through_id FROM conversation_reads WHERE conversation_id = ?',
      row.id,
    );
    const uploads = await this.database.all<AttachmentRow>(
      'SELECT id, uploader_id, name, type, size, message_id FROM conversation_attachments WHERE conversation_id = ? ORDER BY seq',
      row.id,
    );
    const reports = await this.database.all<ReportRow>(
      'SELECT id, message_id, reporter_id, reason, reported_at FROM conversation_message_reports WHERE conversation_id = ? ORDER BY reported_at, id',
      row.id,
    );
    const hidden = await this.database.all<{ message_id: string }>(
      'SELECT message_id FROM conversation_hidden_messages WHERE conversation_id = ?',
      row.id,
    );
    return Conversation.fromSnapshot({
      hiddenMessageIds: hidden.map(each => each.message_id),
      reports: reports.map(each => ({
        id: each.id,
        messageId: each.message_id,
        reporterId: each.reporter_id,
        reason: each.reason,
        reportedAt: each.reported_at,
      })),
      reads: reads.map(each => ({ readerId: each.reader_id, messageId: each.read_through_id })),
      attachments: uploads.map(each => ({
        id: each.id,
        uploaderId: each.uploader_id,
        name: each.name,
        type: each.type,
        size: Number(each.size),
        messageId: each.message_id,
      })),
      id: row.id,
      listingId: row.listing_id,
      travellerId: row.traveller_id,
      bookingId: row.booking_id,
      messages: messages.map(each => ({
        id: each.id,
        senderId: each.sender_id,
        text: each.text,
        sentAt: each.sent_at,
      })),
      version: row.version,
    });
  }
}

function conflict(listingId: string): IResult<undefined> {
  return Result.fail(
    new ConcurrencyConflictException('Messaging', 'The conversation changed since it was read', { listingId }),
  );
}
