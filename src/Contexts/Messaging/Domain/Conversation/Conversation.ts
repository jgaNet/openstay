import { AggregateRoot, Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { MessageText } from './MessageText';
import { CannotWriteToYourOwnListing, NotYourBooking, ViewersDoNotWrite } from './ConversationExceptions';
import { ConversationReadEvent, ConversationStartedEvent, MessageSentEvent } from './ConversationEvents';

/**
 * Who someone is to a conversation, as Listings states it for the listing it is about when the command runs: the listing's host,
 * the caller, and whether the caller manages (owner or manager) or only views the organisation the listing is in.
 */
export interface ConversationAccess {
  hostId: string;
  by: Id;
  managesOrganisation: boolean;
  viewsOrganisation: boolean;
}

export interface MessageSnapshot {
  id: string;
  senderId: string;
  text: string;
  sentAt: string;
}

/** A reader's last read position: the last message they marked the conversation read through. */
export interface ReadSnapshot {
  readerId: string;
  messageId: string;
}

export interface ConversationSnapshot {
  id: string;
  listingId: string;
  travellerId: string;
  bookingId: string | null;
  messages: MessageSnapshot[];
  reads: ReadSnapshot[];
  version: number;
}

type Message = { id: Id; senderId: Id; text: MessageText; sentAt: Date };

/**
 * A conversation between a traveller and the host side of a listing: one per traveller and listing, about one of the
 * traveller's bookings of it or about none. The traveller, the listing's host and the managers of its organisation write in
 * it; its viewers read it. A refused write is a failed Result and changes nothing.
 */
export class Conversation extends AggregateRoot {
  readonly #listingId: string;
  readonly #travellerId: Id;
  #bookingId: string | null;
  readonly #messages: Message[];
  /** Each reader's last read position, by reader id: the id of the last message they marked read through. */
  readonly #reads: Map<string, string>;

  private constructor(
    id: Id,
    listingId: string,
    travellerId: Id,
    bookingId: string | null,
    messages: Message[],
    reads: Map<string, string>,
    version: number,
  ) {
    super(id, version);
    this.#listingId = listingId;
    this.#travellerId = travellerId;
    this.#bookingId = bookingId;
    this.#messages = messages;
    this.#reads = reads;
  }

  /**
   * A traveller's first message to the host of a listing. `bookings` are the ids of the traveller's bookings of the listing: the
   * conversation may be about one of them. The host of the listing cannot write to it.
   */
  static start(input: {
    listingId: string;
    traveller: Id;
    hostId: string;
    text: MessageText;
    bookingId?: string | null;
    bookings: string[];
    sentAt?: Date;
  }): IResult<Conversation> {
    if (input.traveller.value === input.hostId) return Result.fail(new CannotWriteToYourOwnListing());
    const bookingId = input.bookingId ?? null;
    if (bookingId !== null && !input.bookings.includes(bookingId)) return Result.fail(new NotYourBooking());

    const conversation = new Conversation(Id.generate(), input.listingId, input.traveller, bookingId, [], new Map(), 0);
    conversation.record(
      ConversationStartedEvent.set({
        conversationId: conversation._id.value,
        listingId: input.listingId,
        travellerId: input.traveller.value,
      }),
    );
    const message = conversation.#append(input.traveller, input.text, input.sentAt ?? new Date());
    conversation.record(
      MessageSentEvent.set({
        conversationId: conversation._id.value,
        messageId: message.id.value,
        senderId: input.traveller.value,
      }),
    );
    return Result.ok(conversation);
  }

  /** Rebuilds a conversation from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: ConversationSnapshot): Conversation {
    const messages = snapshot.messages.map(each => {
      const text = MessageText.create(each.text);
      if (text.isFailure()) throw new Error(`Conversation ${snapshot.id} holds an invalid message ${each.id}`);
      return { id: new Id(each.id), senderId: new Id(each.senderId), text: text.data, sentAt: new Date(each.sentAt) };
    });
    return new Conversation(
      new Id(snapshot.id),
      snapshot.listingId,
      new Id(snapshot.travellerId),
      snapshot.bookingId,
      messages,
      new Map(snapshot.reads.map(each => [each.readerId, each.messageId])),
      snapshot.version,
    );
  }

  get listingId(): string {
    return this.#listingId;
  }

  get travellerId(): Id {
    return this.#travellerId;
  }

  get bookingId(): string | null {
    return this.#bookingId;
  }

  toSnapshot(): ConversationSnapshot {
    return {
      id: this._id.value,
      listingId: this.#listingId,
      travellerId: this.#travellerId.value,
      bookingId: this.#bookingId,
      messages: this.#messages.map(each => ({
        id: each.id.value,
        senderId: each.senderId.value,
        text: each.text.value,
        sentAt: each.sentAt.toISOString(),
      })),
      reads: [...this.#reads].map(([readerId, messageId]) => ({ readerId, messageId })),
      version: this.version,
    };
  }

  /** Whether the person reads this conversation: the traveller, the host, and the organisation's owner, managers and viewers. */
  canBeReadBy(access: ConversationAccess): boolean {
    return this.#writes(access) || access.viewsOrganisation;
  }

  /** The traveller, the listing's host or a manager of its organisation writes a message; a viewer is refused, and so is anyone else (who reads nothing). */
  send(access: ConversationAccess, text: MessageText, sentAt: Date = new Date()): IResult<undefined> {
    if (!this.#writes(access)) {
      return Result.fail(access.viewsOrganisation ? new ViewersDoNotWrite() : new ConversationNotVisible());
    }
    const message = this.#append(access.by, text, sentAt);
    this.record(
      MessageSentEvent.set({
        conversationId: this._id.value,
        messageId: message.id.value,
        senderId: access.by.value,
      }),
    );
    return Result.ok();
  }

  /**
   * The person marks the conversation read: every message in it so far is read for them, and for nobody else; a message sent after
   * it is unread again. Someone who does not read the conversation is refused, as for one that is not there.
   */
  markReadBy(access: ConversationAccess): IResult<undefined> {
    if (!this.canBeReadBy(access)) return Result.fail(new ConversationNotVisible());
    const last = this.#messages[this.#messages.length - 1];
    if (!last) return Result.ok();
    this.#reads.set(access.by.value, last.id.value);
    this.record(ConversationReadEvent.set({ conversationId: this._id.value, readerId: access.by.value }));
    return Result.ok();
  }

  /** The traveller names one of their bookings of the listing, replacing the one named before; `bookings` are the ids of those they have. */
  aboutBooking(by: Id, bookingId: string, bookings: string[]): IResult<undefined> {
    if (!by.equals(this.#travellerId) || !bookings.includes(bookingId)) return Result.fail(new NotYourBooking());
    this.#bookingId = bookingId;
    return Result.ok();
  }

  /** Whether the person writes in it: the traveller, the host, a manager of the organisation. */
  #writes(access: ConversationAccess): boolean {
    return access.by.equals(this.#travellerId) || access.by.value === access.hostId || access.managesOrganisation;
  }

  #append(sender: Id, text: MessageText, sentAt: Date): Message {
    const message = { id: Id.generate(), senderId: sender, text, sentAt };
    this.#messages.push(message);
    return message;
  }
}

/** The conversation is not there for someone who is not one of its parties: the same as an id that does not exist. */
class ConversationNotVisible extends NotFoundException {
  constructor() {
    super('Messaging', 'Conversation not found');
  }
}
