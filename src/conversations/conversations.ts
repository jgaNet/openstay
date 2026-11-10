import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { Listings } from '../listings/listings';
import { inTransaction } from '../transactions';
import { holdBack } from './contact-details';

/**
 * A message of a conversation, as the caller may see it. `text` is the message as written, or with its contact details held back
 * (`[hidden]`) when `masked` is true: the caller is not its sender, and no booking of its traveller for its listing is paid.
 */
export interface Message {
  id: string;
  senderId: string;
  text: string;
  sentAt: string;
  masked: boolean;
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

/**
 * The conversations the travellers and the hosts of listings keep, in the database they were given. A traveller writes to the host
 * of a published listing, or of a listing it has a booking of; the host side (the host, and the managers of the listing's
 * organisation) answers inside it, and the viewers of the organisation read it and write nothing.
 */
export class Conversations {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
  ) {}

  /**
   * Starts the conversation of a traveller and a listing with its first message, or writes the message in the one that exists.
   * Answers its id, and whether the conversation was started now. A listing the traveller may not write to (not published, and
   * not booked by it) is a 404; the host side of a listing is refused (403); a booking that is not the traveller's own, or not of
   * this listing, is a 404. The check and the write share one transaction, so two first messages cannot start two conversations.
   */
  async start(travellerId: string, input: StartInput): Promise<{ id: string; created: boolean }> {
    return inTransaction(this.database, async () => {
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
      const now = new Date().toISOString();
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
      return { id, created: existing === undefined };
    });
  }

  /**
   * Writes a message in a conversation as `callerId`, and answers the message's id. The traveller writes as long as it may write
   * to the listing; the host side (the host or a manager of the listing's organisation) writes as itself; a viewer of the
   * organisation is refused (403); anyone else gets a 404.
   */
  async write(conversationId: string, callerId: string, text: string): Promise<string> {
    return inTransaction(this.database, async () => {
      const row = await this.row(conversationId);
      if (row.travellerId === callerId) {
        const listing = await this.listings.find(row.listingId);
        await this.checkMayWrite(row.listingId, listing?.status ?? 'draft', callerId);
      } else {
        const standing = await this.listings.standingOn(row.listingId, callerId);
        if (standing === 'viewer') {
          throw new Refusal(403, 'a viewer of an organisation reads conversations and writes in none');
        }
        if (standing === undefined) {
          throw new Refusal(404, NO_CONVERSATION);
        }
      }
      return this.append(conversationId, callerId, text, new Date().toISOString());
    });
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
      .prepare('SELECT id, sender_id, text, sent_at FROM conversation_messages WHERE conversation_id = ? ORDER BY seq')
      .all(id)) as unknown as { id: string; sender_id: string; text: string; sent_at: string }[];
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
                (SELECT m.sent_at FROM conversation_messages m WHERE m.conversation_id = c.id ORDER BY m.seq DESC LIMIT 1) AS last_at,
                (SELECT COUNT(*) FROM conversation_messages m
                  WHERE m.conversation_id = c.id
                    AND m.sender_id <> ?
                    AND m.seq > COALESCE((SELECT r.read_through FROM conversation_reads r
                                           WHERE r.conversation_id = c.id AND r.account_id = ?), 0)) AS unread
           FROM conversations c
           JOIN listings l ON l.id = c.listing_id
          WHERE c.traveller_id = ?
             OR l.host_id = ?
             OR EXISTS (SELECT 1 FROM organisation_members o WHERE o.organisation_id = l.organisation_id AND o.account_id = ?)
          ORDER BY last_at DESC, (SELECT MAX(m.seq) FROM conversation_messages m WHERE m.conversation_id = c.id) DESC`,
      )
      .all(accountId, accountId, accountId, accountId, accountId)) as unknown as {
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
    if (row.travellerId !== viewerId && (await this.listings.standingOn(row.listingId, viewerId)) === undefined) {
      throw new Refusal(404, NO_CONVERSATION);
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
