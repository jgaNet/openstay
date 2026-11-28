import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  AttachmentRecord,
  ConversationRecord,
  ConversationSummaryRecord,
  MessageView,
} from '@Contexts/Messaging/Domain/Conversation/ConversationReadModels';
import { IConversationQueries } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationQueries';

import { AttachmentRow, ConversationRow, MessageRow } from './PostgresConversations';

type SummaryRow = ConversationRow & { unread: number };

type UploadRecordRow = AttachmentRow & {
  conversation_id: string;
  listing_id: string;
  traveller_id: string;
  message_hidden: boolean;
};

/** The conversations as read models, from the tables they are written to. Stateless over the database. */
export class PostgresConversationQueries implements IConversationQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findRecord(id: string): Promise<ConversationRecord | null> {
    const row = await this.database.get<ConversationRow>('SELECT * FROM conversations WHERE id = ?', id);
    if (!row) return null;
    // A message hidden by an upheld report is no part of the conversation any more, for anyone who reads it.
    const messages = await this.database.all<MessageRow>(
      `SELECT id, sender_id, text, sent_at FROM conversation_messages m
       WHERE conversation_id = ? AND NOT EXISTS (SELECT 1 FROM conversation_hidden_messages h WHERE h.message_id = m.id)
       ORDER BY seq`,
      id,
    );
    const uploads = await this.database.all<AttachmentRow>(
      'SELECT id, uploader_id, name, type, size, message_id FROM conversation_attachments WHERE conversation_id = ? AND message_id IS NOT NULL ORDER BY seq',
      id,
    );
    return {
      id: row.id,
      listingId: row.listing_id,
      travellerId: row.traveller_id,
      bookingId: row.booking_id,
      messages: messages.map((each): MessageView => ({
        id: each.id,
        senderId: each.sender_id,
        text: each.text,
        sentAt: each.sent_at,
        attachments: uploads
          .filter(upload => upload.message_id === each.id)
          .map(upload => ({ id: upload.id, name: upload.name, type: upload.type, size: Number(upload.size) })),
      })),
    };
  }

  async findReportedMessageIds(conversationId: string, reader: string): Promise<string[]> {
    const rows = await this.database.all<{ message_id: string }>(
      'SELECT message_id FROM conversation_message_reports WHERE conversation_id = ? AND reporter_id = ?',
      conversationId,
      reader,
    );
    return rows.map(each => each.message_id);
  }

  async findAttachmentRecord(id: string): Promise<AttachmentRecord | null> {
    const row = await this.database.get<UploadRecordRow>(
      `SELECT a.id, a.uploader_id, a.name, a.type, a.size, a.message_id, c.id AS conversation_id,
              c.listing_id, c.traveller_id,
              EXISTS (SELECT 1 FROM conversation_hidden_messages h WHERE h.message_id = a.message_id) AS message_hidden
       FROM conversation_attachments a JOIN conversations c ON c.id = a.conversation_id
       WHERE a.id = ?`,
      id,
    );
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      size: Number(row.size),
      uploaderId: row.uploader_id,
      messageId: row.message_id,
      messageHidden: Boolean(row.message_hidden),
      conversationId: row.conversation_id,
      listingId: row.listing_id,
      travellerId: row.traveller_id,
    };
  }

  async findSummaries(reader: string, listingIds: string[]): Promise<ConversationSummaryRecord[]> {
    // The messages after the reader's last read one, in the order they were written (seq), that the reader did not send. Before
    // any read, the position is 0: every message counts.
    const rows = await this.database.all<SummaryRow>(
      `SELECT c.*, (
         SELECT COUNT(*) FROM conversation_messages m
         WHERE m.conversation_id = c.id AND m.sender_id <> ?
           AND NOT EXISTS (SELECT 1 FROM conversation_message_reports x WHERE x.message_id = m.id AND x.reporter_id = ?)
           AND NOT EXISTS (SELECT 1 FROM conversation_hidden_messages h WHERE h.message_id = m.id)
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
