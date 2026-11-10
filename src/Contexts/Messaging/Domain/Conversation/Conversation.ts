import { AggregateRoot, Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { MessageText } from './MessageText';
import { AttachmentFile, AttachmentType } from './AttachmentFile';
import {
  AttachmentAlreadyAttached,
  CannotWriteToYourOwnListing,
  NotYourAttachment,
  NotYourBooking,
  ViewersDoNotWrite,
} from './ConversationExceptions';
import {
  AttachmentUploadedEvent,
  ConversationReadEvent,
  ConversationStartedEvent,
  MessageSentEvent,
} from './ConversationEvents';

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

/** An upload to the conversation, and the message it is attached to once one of its parties sends it. */
export interface AttachmentSnapshot {
  id: string;
  uploaderId: string;
  name: string;
  type: string;
  size: number;
  messageId: string | null;
}

export interface ConversationSnapshot {
  id: string;
  listingId: string;
  travellerId: string;
  bookingId: string | null;
  messages: MessageSnapshot[];
  reads: ReadSnapshot[];
  /** The uploads of the conversation; none when the snapshot predates them. */
  attachments?: AttachmentSnapshot[];
  version: number;
}

/** What an upload answers: its id, its name, its type read from its bytes, and its size in bytes. */
export interface UploadedAttachment {
  id: string;
  name: string;
  type: AttachmentType;
  size: number;
}

type Message = { id: Id; senderId: Id; text: MessageText; sentAt: Date };

type Attachment = {
  id: string;
  uploaderId: string;
  name: string;
  type: AttachmentType;
  size: number;
  messageId: string | null;
};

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
  /** The uploads of the conversation, in the order they were made; each is attached to one message at most. */
  readonly #attachments: Attachment[];

  private constructor(
    id: Id,
    listingId: string,
    travellerId: Id,
    bookingId: string | null,
    messages: Message[],
    reads: Map<string, string>,
    attachments: Attachment[],
    version: number,
  ) {
    super(id, version);
    this.#listingId = listingId;
    this.#travellerId = travellerId;
    this.#bookingId = bookingId;
    this.#messages = messages;
    this.#reads = reads;
    this.#attachments = attachments;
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

    const conversation = new Conversation(
      Id.generate(),
      input.listingId,
      input.traveller,
      bookingId,
      [],
      new Map(),
      [],
      0,
    );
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
        travellerId: input.traveller.value,
        hostId: input.hostId,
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
    const attachments = (snapshot.attachments ?? []).map(each => {
      if (!AttachmentFile.isType(each.type)) {
        throw new Error(`Conversation ${snapshot.id} holds an upload ${each.id} of an unknown type`);
      }
      return { ...each, type: each.type };
    });
    return new Conversation(
      new Id(snapshot.id),
      snapshot.listingId,
      new Id(snapshot.travellerId),
      snapshot.bookingId,
      messages,
      new Map(snapshot.reads.map(each => [each.readerId, each.messageId])),
      attachments,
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
      attachments: this.#attachments.map(each => ({ ...each })),
      version: this.version,
    };
  }

  /** Whether the person reads this conversation: the traveller, the host, and the organisation's owner, managers and viewers. */
  canBeReadBy(access: ConversationAccess): boolean {
    return this.#writes(access) || access.viewsOrganisation;
  }

  /**
   * The traveller, the listing's host or a manager of its organisation writes a message; a viewer is refused, and so is anyone else (who
   * reads nothing). `attachmentIds` are uploads of the sender to this conversation, not attached yet: each is attached to the message once.
   */
  send(
    access: ConversationAccess,
    text: MessageText,
    sentAt: Date = new Date(),
    attachmentIds: string[] = [],
  ): IResult<undefined> {
    if (!this.#writes(access)) {
      return Result.fail(access.viewsOrganisation ? new ViewersDoNotWrite() : new ConversationNotVisible());
    }
    const attached = this.#unattached(attachmentIds, access.by);
    if (attached.isFailure()) return Result.fail(attached.error);

    const message = this.#append(access.by, text, sentAt);
    for (const each of attached.data) each.messageId = message.id.value;
    this.record(
      MessageSentEvent.set({
        conversationId: this._id.value,
        messageId: message.id.value,
        senderId: access.by.value,
        travellerId: this.#travellerId.value,
        hostId: access.hostId,
      }),
    );
    return Result.ok();
  }

  /**
   * Someone who writes in the conversation uploads a file to it: the name and the bytes are checked here, and the type is read from
   * the bytes. The file is attached to no message until its uploader sends one with it.
   */
  upload(access: ConversationAccess, input: { name: unknown; bytes: Uint8Array }): IResult<UploadedAttachment> {
    if (!this.#writes(access)) {
      return Result.fail(access.viewsOrganisation ? new ViewersDoNotWrite() : new ConversationNotVisible());
    }
    const file = AttachmentFile.create(input.name, input.bytes);
    if (file.isFailure()) return Result.fail(file.error);

    const attachment: Attachment = {
      id: Id.generate().value,
      uploaderId: access.by.value,
      name: file.data.name,
      type: file.data.type,
      size: file.data.size,
      messageId: null,
    };
    this.#attachments.push(attachment);
    this.record(
      AttachmentUploadedEvent.set({
        conversationId: this._id.value,
        attachmentId: attachment.id,
        uploaderId: access.by.value,
      }),
    );
    return Result.ok({ id: attachment.id, name: attachment.name, type: attachment.type, size: attachment.size });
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

  /** The uploads named: each the sender's own, and not attached to a message yet. An upload is attached once, so a repeated id is refused too. */
  #unattached(ids: string[], sender: Id): IResult<Attachment[]> {
    const named = new Set<string>();
    const found: Attachment[] = [];
    for (const id of ids) {
      if (named.has(id)) return Result.fail(new AttachmentAlreadyAttached());
      named.add(id);
      const attachment = this.#attachments.find(each => each.id === id);
      if (!attachment || attachment.uploaderId !== sender.value) return Result.fail(new NotYourAttachment());
      if (attachment.messageId !== null) return Result.fail(new AttachmentAlreadyAttached());
      found.push(attachment);
    }
    return Result.ok(found);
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
