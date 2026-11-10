import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  ConversationRecord,
  ConversationSummaryRecord,
} from '@Contexts/Messaging/Domain/Conversation/ConversationReadModels';
import { IConversationQueries } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationQueries';

import { ConversationRow, MessageRow } from './PostgresConversations';

type SummaryRow = ConversationRow & { unread: number };

/** The conversations as read models, from the tables they are written to. Stateless over the database. */
export class PostgresConversationQueries implements IConversationQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findRecord(id: string): Promise<ConversationRecord | null> {
    const row = await this.database.get<ConversationRow>('SELECT * FROM conversations WHERE id = ?', id);
    if (!row) return null;
    const messages = await this.database.all<MessageRow>(
      'SELECT id, sender_id, text, sent_at FROM conversation_messages WHERE conversation_id = ? ORDER BY seq',
      id,
    );
    return {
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
    };
  }

  async findSummaries(reader: string, listingIds: string[]): Promise<ConversationSummaryRecord[]> {
    // The messages after the reader's last read one, in the order they were written (seq), that the reader did not send. Before
    // any read, the position is 0: every message counts.
    const rows = await this.database.all<SummaryRow>(
      `SELECT c.*, (
         SELECT COUNT(*) FROM conversation_messages m
         WHERE m.conversation_id = c.id AND m.sender_id <> ?
           AND m.seq > COALESCE((
             SELECT rm.seq FROM conversation_reads r
             JOIN conversation_messages rm ON rm.id = r.read_through_id
             WHERE r.conversation_id = c.id AND r.reader_id = ?
           ), 0)
       ) AS unread
       FROM conversations c
       WHERE c.traveller_id = ? OR c.listing_id IN (SELECT value FROM json_array_elements_text(?::json))
       ORDER BY c.last_message_at COLLATE "C" DESC, c.id COLLATE "C"`,
      reader,
      reader,
      reader,
      JSON.stringify(listingIds),
    );
    return rows.map(row => ({
      id: row.id,
      listingId: row.listing_id,
      travellerId: row.traveller_id,
      lastMessageAt: row.last_message_at,
      unread: Number(row.unread),
    }));
  }
}
