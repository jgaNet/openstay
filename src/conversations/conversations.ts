import { clockIso } from '../clock';
import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { Listings } from '../listings/listings';
import { MESSAGE_NOT_UPHELD } from '../moderation/moderation';
import { Notice, Notices } from '../notices/notices';
import { inTransaction } from '../transactions';
import { holdBack } from './contact-details';
import { checkSameMessage } from '../flags/flags';
import { AttachmentType, isValidName, MAX_ATTACHMENT_BYTES, typeOf } from './attachment-types';

/** A file sent in a message, as its readers see it: its id, its file name, its type and its size in bytes. */
export interface AttachmentInfo {
  id: string;
  name: string;
  type: AttachmentType;
  size: number;
}

/**
 * A message of a conversation, as the caller may see it. `text` is the message as written, or with its contact details held back
 * (`[hidden]`) when `masked` is true: the caller is not its sender, and no booking of its traveller for its listing is paid.
 * `attachments` are the files sent with it, in the order they were listed, passed on as uploaded.
 */
export interface Message {
  id: string;
  senderId: string;
  text: string;
  sentAt: string;
  masked: boolean;
  attachments: AttachmentInfo[];
}

/** A conversation between a traveller and the host of a listing, with its messages in the order they were sent. */
export interface Conversation {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  bookingId: string | null;
  messages: Message[];
}

/** A conversation as its list shows it: when its latest message was sent, and how many of its messages are unread for the caller. */
export interface ConversationSummary {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  lastMessageAt: string;
  unread: number;
}

export interface StartInput {
  listingId: string;
  text: string;
  bookingId?: string;
}

/** Refused when the conversation is not one its caller may read: the same answer as one that does not exist. */
const NO_CONVERSATION = 'there is no such conversation';
const NO_LISTING = 'there is no such listing';
const NO_ATTACHMENT = 'there is no such attachment';
const NO_MESSAGE = 'there is no such message';

/** SQL: whether the account (the placeholder given) has reported the message (the column given). */
const REPORTED_BY = (messageColumn: string, accountPlaceholder: string) =>
  `EXISTS (SELECT 1 FROM message_reports r WHERE r.message_id = ${messageColumn} AND r.reporter_id = ${accountPlaceholder})`;

/**
 * The conversations the travellers and the hosts of listings keep, in the database they were given. A traveller writes to the host
 * of a published listing, or of a listing it has a booking of; the host side (the host, and the managers of the listing's
 * organisation) answers inside it, and the viewers of the organisation read it and write nothing.
 */
export class Conversations {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
    private readonly notices: Notices,
  ) {}

  /**
   * Starts the conversation of a traveller and a listing with its first message, or writes the message in the one that exists.
   * Answers its id, and whether the conversation was started now. A listing the traveller may not write to (not published, and
   * not booked by it) is a 404; the host side of a listing is refused (403); a booking that is not the traveller's own, or not of
   * this listing, is a 404. The check and the write share one transaction, so two first messages cannot start two conversations.
   * The message's notice to the listing's host is sent once the transaction has committed.
   */
  async start(travellerId: string, input: StartInput): Promise<{ id: string; created: boolean }> {
    const started = await inTransaction(this.database, async () => {
      const listing = await this.listings.find(input.listingId);
      if (listing === undefined) {
        throw new Refusal(404, NO_LISTING);
      }
      if ((await this.listings.standingOn(listing.id, travellerId)) !== undefined) {
        throw new Refusal(403, 'the host side of a listing answers its conversations; it does not start them');
      }
      await this.checkMayWrite(listing.id, listing.status, travellerId);
      if (input.bookingId !== undefined) {
        await this.checkBookingOf(input.bookingId, travellerId, listing.id);
      }
      const existing = (await this.database
        .prepare('SELECT id FROM conversations WHERE listing_id = ? AND traveller_id = ?')
        .get(listing.id, travellerId)) as { id: string } | undefined;
      const now = clockIso();
      let id: string;
      if (existing) {
        id = existing.id;
        if (input.bookingId !== undefined) {
          await this.database.prepare('UPDATE conversations SET booking_id = ? WHERE id = ?').run(input.bookingId, id);
        }
      } else {
        id = randomUUID();
        await this.database
          .prepare(
            'INSERT INTO conversations (id, listing_id, traveller_id, booking_id, created_at) VALUES (?, ?, ?, ?, ?)',
          )
          .run(id, listing.id, travellerId, input.bookingId ?? null, now);
      }
      await this.append(id, travellerId, input.text, now);
      if (existing === undefined) {
        await checkSameMessage(this.database, travellerId, input.text, now);
      }
      const notice = await this.noticeOf({ id, travellerId, hostId: listing.hostId }, travellerId, now);
      return { id, created: existing === undefined, notice };
    });
    if (started.notice) {
      await this.notices.deliver(started.notice);
    }
    return { id: started.id, created: started.created };
  }

  /**
   * Writes a message in a conversation as `callerId`, and answers the message's id. The traveller writes as long as it may write
   * to the listing; the host side (the host or a manager of the listing's organisation) writes as itself; a viewer of the
   * organisation is refused (403); anyone else gets a 404.
   *
   * `attachmentIds` are uploads of `callerId` to this conversation that no message has sent yet; they are sent with the message,
   * in the order listed. Any other id, a repeated one, or one already sent refuses the whole message, which is not written.
   * The message's notice is sent once the transaction has committed.
   */
  async write(conversationId: string, callerId: string, text: string, attachmentIds: string[] = []): Promise<string> {
    const written = await inTransaction(this.database, async () => {
      const row = await this.row(conversationId);
      await this.checkMayWriteIn(row, callerId);
      await this.checkUploadsToSend(conversationId, callerId, attachmentIds);
      const sentAt = clockIso();
      const messageId = await this.append(conversationId, callerId, text, sentAt);
      for (const [position, attachmentId] of attachmentIds.entries()) {
        await this.database
          .prepare('UPDATE attachments SET message_id = ?, position = ? WHERE id = ?')
          .run(messageId, position, attachmentId);
      }
      const notice = await this.noticeOf(row, callerId, sentAt);
      return { messageId, notice };
    });
    if (written.notice) {
      await this.notices.deliver(written.notice);
    }
    return written.messageId;
  }

  /**
   * Uploads a file to a conversation as `callerId`, and answers its id, type and size. Whoever may write in the conversation may
   * upload to it (the same refusals as `write`). The file is a PDF, a JPEG or a PNG by its first bytes, and 1 byte to 5 MB; a file
   * name is 1 to 200 characters. Until a message sends it, only its uploader may download it.
   */
  async upload(
    conversationId: string,
    callerId: string,
    name: string,
    content: Buffer,
  ): Promise<{ id: string; type: AttachmentType; size: number }> {
    return inTransaction(this.database, async () => {
      const row = await this.row(conversationId);
      await this.checkMayWriteIn(row, callerId);
      if (!isValidName(name)) {
        throw new Refusal(422, 'a file name is 1 to 200 characters');
      }
      if (content.length === 0 || content.length > MAX_ATTACHMENT_BYTES) {
        throw new Refusal(422, 'a file is 1 byte to 5 MB');
      }
      const type = typeOf(content);
      if (type === undefined) {
        throw new Refusal(422, 'a file is a PDF, a JPEG or a PNG');
      }
      const id = randomUUID();
      await this.database
        .prepare(
          'INSERT INTO attachments (id, conversation_id, uploader_id, name, type, size, content, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(id, conversationId, callerId, name, type, content.length, content, clockIso());
      return { id, type, size: content.length };
    });
  }

  /**
   * The file of an attachment, as `{ name, type, content }`, when `viewerId` may read it: once a message carries it, anyone who
   * may read its conversation; until then only its uploader. Otherwise a 404, the same as a file that does not exist.
   */
  async attachmentOf(id: string, viewerId: string): Promise<{ name: string; type: AttachmentType; content: Buffer }> {
    const found = (await this.database
      .prepare('SELECT conversation_id, uploader_id, name, type, content, message_id FROM attachments WHERE id = ?')
      .get(id)) as unknown as
      | {
          conversation_id: string;
          uploader_id: string;
          name: string;
          type: AttachmentType;
          content: Buffer;
          message_id: string | null;
        }
      | undefined;
    if (found === undefined) {
      throw new Refusal(404, NO_ATTACHMENT);
    }
    const visible =
      found.message_id === null
        ? found.uploader_id === viewerId
        : (await this.mayRead(await this.row(found.conversation_id), viewerId)) &&
          !(await this.hasReported(found.message_id, viewerId)) &&
          !(await this.isUpheld(found.message_id));
    if (!visible) {
      throw new Refusal(404, NO_ATTACHMENT);
    }
    return { name: found.name, type: found.type, content: found.content };
  }

  /**
   * The conversation, when `viewerId` may read it: its traveller, or anyone on the host side or a viewer of its listing. Otherwise a
   * 404. Contact details in a message are held back from everyone but its sender until a booking of its traveller for its listing
   * is paid; the paid state is read from what is stored, and nothing is stored by reading.
   */
  async get(id: string, viewerId: string): Promise<Conversation> {
    const row = await this.row(id);
    await this.checkMayRead(row, viewerId);
    const messages = (await this.database
      .prepare(
        `SELECT m.id, m.sender_id, m.text, m.sent_at FROM conversation_messages m
          WHERE m.conversation_id = ? AND NOT ${REPORTED_BY('m.id', '?')} AND ${MESSAGE_NOT_UPHELD('m.id')}
          ORDER BY m.seq`,
      )
      .all(id, viewerId)) as unknown as { id: string; sender_id: string; text: string; sent_at: string }[];
    const attached = (await this.database
      .prepare(
        `SELECT id, message_id, name, type, size FROM attachments
          WHERE conversation_id = ? AND message_id IS NOT NULL AND ${MESSAGE_NOT_UPHELD('attachments.message_id')}
          ORDER BY message_id, position`,
      )
      .all(id)) as unknown as { id: string; message_id: string; name: string; type: AttachmentType; size: number }[];
    const attachmentsOf = new Map<string, AttachmentInfo[]>();
    for (const file of attached) {
      const list = attachmentsOf.get(file.message_id) ?? [];
      list.push({ id: file.id, name: file.name, type: file.type, size: file.size });
      attachmentsOf.set(file.message_id, list);
    }
    const paid = await this.isPaid(row.travellerId, row.listingId);
    return {
      id: row.id,
      listingId: row.listingId,
      travellerId: row.travellerId,
      hostId: row.hostId,
      bookingId: row.bookingId,
      messages: messages.map(message => {
        const shown = paid || message.sender_id === viewerId ? message.text : holdBack(message.text);
        return {
          id: message.id,
          senderId: message.sender_id,
          text: shown,
          sentAt: message.sent_at,
          masked: shown !== message.text,
          attachments: attachmentsOf.get(message.id) ?? [],
        };
      }),
    };
  }

  /**
   * The conversations `accountId` may read, as traveller, host, manager or viewer, the latest message first. Ties in time are
   * broken by the order the messages were sent. Each one counts the messages unread for `accountId`.
   */
  async mine(accountId: string): Promise<ConversationSummary[]> {
    const rows = (await this.database
      .prepare(
        `SELECT c.id, c.listing_id, c.traveller_id, l.host_id,
                COALESCE((SELECT m.sent_at FROM conversation_messages m
                           WHERE m.conversation_id = c.id AND ${MESSAGE_NOT_UPHELD('m.id')}
                           ORDER BY m.seq DESC LIMIT 1), c.created_at) AS last_at,
                (SELECT COUNT(*) FROM conversation_messages m
                  WHERE m.conversation_id = c.id
                    AND m.sender_id <> ?
                    AND NOT ${REPORTED_BY('m.id', '?')}
                    AND ${MESSAGE_NOT_UPHELD('m.id')}
                    AND m.seq > COALESCE((SELECT r.read_through FROM conversation_reads r
                                           WHERE r.conversation_id = c.id AND r.account_id = ?), 0)) AS unread
           FROM conversations c
           JOIN listings l ON l.id = c.listing_id
          WHERE c.traveller_id = ?
             OR l.host_id = ?
             OR EXISTS (SELECT 1 FROM organisation_members o WHERE o.organisation_id = l.organisation_id AND o.account_id = ?)
          ORDER BY last_at DESC, (SELECT MAX(m.seq) FROM conversation_messages m
                                   WHERE m.conversation_id = c.id AND ${MESSAGE_NOT_UPHELD('m.id')}) DESC`,
      )
      .all(accountId, accountId, accountId, accountId, accountId, accountId)) as unknown as {
      id: string;
      listing_id: string;
      traveller_id: string;
      host_id: string;
      last_at: string;
      unread: number;
    }[];
    return rows.map(row => ({
      id: row.id,
      listingId: row.listing_id,
      travellerId: row.traveller_id,
      hostId: row.host_id,
      lastMessageAt: row.last_at,
      unread: row.unread,
    }));
  }

  /**
   * Marks a conversation read for `readerId`: every message in it so far is read for them, and for nobody else. A message sent
   * after this is unread again. Only a conversation the reader may read is marked; any other is a 404. Reading the conversation
   * marks nothing.
   */
  async markRead(id: string, readerId: string): Promise<void> {
    return inTransaction(this.database, async () => {
      const row = await this.row(id);
      await this.checkMayRead(row, readerId);
      await this.database
        .prepare(
          `INSERT INTO conversation_reads (conversation_id, account_id, read_through)
           VALUES (?, ?, (SELECT COALESCE(MAX(seq), 0) FROM conversation_messages WHERE conversation_id = ?))
           ON CONFLICT (conversation_id, account_id) DO UPDATE SET read_through = EXCLUDED.read_through`,
        )
        .run(id, readerId, id);
    });
  }

  /**
   * Reports a message as `reporterId`, with a reason of 1 to 500 characters, and answers the report's id. Only a message of the
   * other side of its conversation may be reported: a message of the traveller by the host side (the host or a manager), and a
   * message of the host side by the traveller. Nobody reports their own message (403), a viewer reports nothing (403), and a
   * message of the reporter's own side is refused (403). A message the reporter may not read, or that does not exist, is a 404.
   * An account reports a message once; a second report is a 409. The message is then left out of the conversation for the
   * reporter alone, and nothing else about it changes. The report is kept open until an administrator closes it.
   */
  async report(messageId: string, reporterId: string, reason: string): Promise<string> {
    return inTransaction(this.database, async () => {
      const message = (await this.database
        .prepare('SELECT conversation_id, sender_id FROM conversation_messages WHERE id = ?')
        .get(messageId)) as unknown as { conversation_id: string; sender_id: string } | undefined;
      if (message === undefined) {
        throw new Refusal(404, NO_MESSAGE);
      }
      const row = await this.row(message.conversation_id);
      if (!(await this.mayRead(row, reporterId)) || (await this.isUpheld(messageId))) {
        throw new Refusal(404, NO_MESSAGE);
      }
      if (message.sender_id === reporterId) {
        throw new Refusal(403, 'nobody reports their own message');
      }
      if (reporterId !== row.travellerId) {
        const standing = await this.listings.standingOn(row.listingId, reporterId);
        if (standing === 'viewer') {
          throw new Refusal(403, 'a viewer of an organisation reads conversations and reports none');
        }
        if (message.sender_id !== row.travellerId) {
          throw new Refusal(403, 'a message of the host side is reported by the traveller');
        }
      }
      if (await this.hasReported(messageId, reporterId)) {
        throw new Refusal(409, 'a message is reported once');
      }
      const id = randomUUID();
      await this.database
        .prepare('INSERT INTO message_reports (id, message_id, reporter_id, reason, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, messageId, reporterId, reason, clockIso());
      return id;
    });
  }

  /** Whether the account has reported the message: a reported message is left out of its conversation for that account alone. */
  private async hasReported(messageId: string, accountId: string): Promise<boolean> {
    const found = await this.database
      .prepare('SELECT 1 AS found FROM message_reports WHERE message_id = ? AND reporter_id = ? LIMIT 1')
      .get(messageId, accountId);
    return found !== undefined;
  }

  /** Whether an administrator upheld a report of the message: an upheld message is hidden from both parties (request 65). */
  private async isUpheld(messageId: string): Promise<boolean> {
    const found = await this.database
      .prepare("SELECT 1 AS found FROM message_reports WHERE message_id = ? AND outcome = 'upheld' LIMIT 1")
      .get(messageId);
    return found !== undefined;
  }

  /** The messages unread for `accountId` in all the conversations it reads: the sum of their unread counts. */
  async unreadTotal(accountId: string): Promise<number> {
    const conversations = await this.mine(accountId);
    return conversations.reduce((total, conversation) => total + conversation.unread, 0);
  }

  /** Whether a booking of the traveller for the listing has been paid: its payment succeeded, or was declared paid by the host. */
  private async isPaid(travellerId: string, listingId: string): Promise<boolean> {
    const found = await this.database
      .prepare(
        `SELECT 1 AS found FROM bookings b JOIN payments p ON p.booking_id = b.id
          WHERE b.traveller_id = ? AND b.listing_id = ? AND p.status IN ('succeeded', 'declared') LIMIT 1`,
      )
      .get(travellerId, listingId);
    return found !== undefined;
  }

  /** A conversation's viewer may read it when they are its traveller, or on the host side or a viewer of its listing. Otherwise a 404. */
  private async checkMayRead(row: { travellerId: string; listingId: string }, viewerId: string): Promise<void> {
    if (!(await this.mayRead(row, viewerId))) {
      throw new Refusal(404, NO_CONVERSATION);
    }
  }

  private async mayRead(row: { travellerId: string; listingId: string }, viewerId: string): Promise<boolean> {
    return row.travellerId === viewerId || (await this.listings.standingOn(row.listingId, viewerId)) !== undefined;
  }

  /**
   * Whether `callerId` may write in the conversation: the traveller, as long as it may write to the listing; the host side, as
   * itself. A viewer of the organisation is refused (403); anyone else gets a 404.
   */
  private async checkMayWriteIn(row: { travellerId: string; listingId: string }, callerId: string): Promise<void> {
    if (row.travellerId === callerId) {
      const listing = await this.listings.find(row.listingId);
      await this.checkMayWrite(row.listingId, listing?.status ?? 'draft', callerId);
      return;
    }
    const standing = await this.listings.standingOn(row.listingId, callerId);
    if (standing === 'viewer') {
      throw new Refusal(403, 'a viewer of an organisation reads conversations and writes in none');
    }
    if (standing === undefined) {
      throw new Refusal(404, NO_CONVERSATION);
    }
  }

  /**
   * The uploads a message sends: each id is an upload of `callerId` to this conversation that no message has sent yet. An id that
   * is none of those is a 404; one already sent is a 409; one listed twice is a 409 too.
   */
  private async checkUploadsToSend(conversationId: string, callerId: string, attachmentIds: string[]): Promise<void> {
    if (new Set(attachmentIds).size !== attachmentIds.length) {
      throw new Refusal(409, 'an attachment is listed twice');
    }
    for (const attachmentId of attachmentIds) {
      const upload = (await this.database
        .prepare('SELECT message_id FROM attachments WHERE id = ? AND conversation_id = ? AND uploader_id = ?')
        .get(attachmentId, conversationId, callerId)) as unknown as { message_id: string | null } | undefined;
      if (upload === undefined) {
        throw new Refusal(404, NO_ATTACHMENT);
      }
      if (upload.message_id !== null) {
        throw new Refusal(409, 'an attachment is sent once');
      }
    }
  }

  /** The conversation row with its listing's host, or a 404 when there is none. */
  private async row(id: string) {
    const row = (await this.database
      .prepare(
        `SELECT c.id, c.listing_id, c.traveller_id, c.booking_id, l.host_id
           FROM conversations c JOIN listings l ON l.id = c.listing_id WHERE c.id = ?`,
      )
      .get(id)) as unknown as
      { id: string; listing_id: string; traveller_id: string; booking_id: string | null; host_id: string } | undefined;
    if (row === undefined) {
      throw new Refusal(404, NO_CONVERSATION);
    }
    return {
      id: row.id,
      listingId: row.listing_id,
      travellerId: row.traveller_id,
      hostId: row.host_id,
      bookingId: row.booking_id,
    };
  }

  /** A traveller writes to a published listing, or to one it has a booking of (whatever the booking's status). */
  private async checkMayWrite(listingId: string, status: string, travellerId: string): Promise<void> {
    if (status === 'published') {
      return;
    }
    const booked = await this.database
      .prepare('SELECT 1 AS found FROM bookings WHERE listing_id = ? AND traveller_id = ? LIMIT 1')
      .get(listingId, travellerId);
    if (booked === undefined) {
      throw new Refusal(404, NO_LISTING);
    }
  }

  /** The booking must be the traveller's own, of this listing; otherwise it is refused as not found. */
  private async checkBookingOf(bookingId: string, travellerId: string, listingId: string): Promise<void> {
    const booking = (await this.database
      .prepare('SELECT traveller_id, listing_id FROM bookings WHERE id = ?')
      .get(bookingId)) as unknown as { traveller_id: string; listing_id: string } | undefined;
    if (booking === undefined || booking.traveller_id !== travellerId || booking.listing_id !== listingId) {
      throw new Refusal(404, 'there is no such booking');
    }
  }

  /**
   * The notice a message sent at `at` makes, inside its transaction: to the listing's host when the traveller writes, to the
   * traveller when the host side writes. The sender is never told, and managers and viewers are never told. Undefined when the
   * recipient was told within the window already.
   */
  private async noticeOf(
    conversation: { id: string; travellerId: string; hostId: string },
    senderId: string,
    at: string,
  ): Promise<Notice | undefined> {
    const recipient = senderId === conversation.travellerId ? conversation.hostId : conversation.travellerId;
    if (recipient === senderId) {
      return undefined;
    }
    return this.notices.recordMessage(conversation.id, recipient, at);
  }

  private async append(conversationId: string, senderId: string, text: string, sentAt: string): Promise<string> {
    const id = randomUUID();
    await this.database
      .prepare(
        'INSERT INTO conversation_messages (id, conversation_id, sender_id, text, sent_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(id, conversationId, senderId, text, sentAt);
    return id;
  }
}
