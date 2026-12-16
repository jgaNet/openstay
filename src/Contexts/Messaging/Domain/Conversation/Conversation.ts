import { AggregateRoot, Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { MessageText } from './MessageText';
import { ReportReason } from './ReportReason';
import { AttachmentFile, AttachmentType } from './AttachmentFile';
import {
  AttachmentAlreadyAttached,
  CannotReportThisMessage,
  CannotWriteToYourOwnListing,
  MessageAlreadyReported,
  NotYourAttachment,
  NotYourBooking,
  ViewersDoNotWrite,
} from './ConversationExceptions';
import {
  AttachmentUploadedEvent,
  ConversationReadEvent,
  ConversationStartedEvent,
  MessageHiddenEvent,
  MessageShownAgainEvent,
  MessageReportedEvent,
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

/** A message reported by one of the readers: the report's id, who reported it, why and when. Kept with the conversation. */
export interface ReportSnapshot {
  id: string;
  messageId: string;
  reporterId: string;
  reason: string;
  reportedAt: string;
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
  /** The reports of its messages; none when the snapshot predates them. */
  reports?: ReportSnapshot[];
  /** The messages hidden from both parties, by an upheld report; none when the snapshot predates them. */
  hiddenMessageIds?: string[];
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

type Report = { id: string; messageId: string; reporterId: string; reason: ReportReason; reportedAt: Date };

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
  /** The messages reported, by whom: a reporter reports a message once, and no longer sees it. */
  readonly #reports: Report[];
  /** The messages hidden from both parties because a report of them was upheld: no one reads them, counts them or downloads their files. */
  readonly #hidden: Set<string>;

  private constructor(
    id: Id,
    listingId: string,
    travellerId: Id,
    bookingId: string | null,
    messages: Message[],
    reads: Map<string, string>,
    attachments: Attachment[],
    reports: Report[],
    hidden: Set<string>,
    version: number,
  ) {
    super(id, version);
    this.#listingId = listingId;
    this.#travellerId = travellerId;
    this.#bookingId = bookingId;
    this.#messages = messages;
    this.#reads = reads;
    this.#attachments = attachments;
    this.#reports = reports;
    this.#hidden = hidden;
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
    sentAt: Date;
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
      [],
      new Set(),
      0,
    );
    const message = conversation.#append(input.traveller, input.text, input.sentAt);
    conversation.record(
      ConversationStartedEvent.set({
        conversationId: conversation._id.value,
        listingId: input.listingId,
        travellerId: input.traveller.value,
        hostId: input.hostId,
        text: input.text.value,
        startedAt: message.sentAt.toISOString(),
      }),
    );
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
    const reports = (snapshot.reports ?? []).map(each => {
      const reason = ReportReason.create(each.reason);
      if (reason.isFailure()) throw new Error(`Conversation ${snapshot.id} holds an invalid report ${each.id}`);
      return { ...each, reason: reason.data, reportedAt: new Date(each.reportedAt) };
    });
    return new Conversation(
      new Id(snapshot.id),
      snapshot.listingId,
      new Id(snapshot.travellerId),
      snapshot.bookingId,
      messages,
      new Map(snapshot.reads.map(each => [each.readerId, each.messageId])),
      attachments,
      reports,
      new Set(snapshot.hiddenMessageIds ?? []),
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
      reports: this.#reports.map(each => ({
        id: each.id,
        messageId: each.messageId,
        reporterId: each.reporterId,
        reason: each.reason.value,
        reportedAt: each.reportedAt.toISOString(),
      })),
      hiddenMessageIds: [...this.#hidden],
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
  send(access: ConversationAccess, text: MessageText, sentAt: Date, attachmentIds: string[] = []): IResult<undefined> {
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

  /**
   * Someone on the other side of the conversation from the message's sender reports it, once: a message of the traveller by the host or a
   * manager, a message of the host's side by the traveller. A viewer reports nothing, nobody reports their own message, and whoever does
   * not read the conversation, or names a message that is not in it, is refused as for a conversation that is not there. Returns the
   * report's id; from then on the message is hidden from the reporter.
   */
  report(access: ConversationAccess, messageId: string, reason: ReportReason, reportedAt: Date): IResult<string> {
    const message = this.#messages.find(each => each.id.value === messageId);
    if (!message || this.#hidden.has(messageId) || !this.canBeReadBy(access))
      return Result.fail(new ConversationNotVisible());
    const reporterIsTraveller = access.by.equals(this.#travellerId);
    const reporterIsHostSide = access.by.value === access.hostId || access.managesOrganisation;
    const senderIsTraveller = message.senderId.equals(this.#travellerId);
    const otherSide = senderIsTraveller ? reporterIsHostSide && !reporterIsTraveller : reporterIsTraveller;
    if (!otherSide || message.senderId.equals(access.by)) return Result.fail(new CannotReportThisMessage());
    if (this.#reports.some(each => each.messageId === messageId && each.reporterId === access.by.value)) {
      return Result.fail(new MessageAlreadyReported());
    }

    const report: Report = { id: Id.generate().value, messageId, reporterId: access.by.value, reason, reportedAt };
    this.#reports.push(report);
    this.record(
      MessageReportedEvent.set({
        reportId: report.id,
        conversationId: this._id.value,
        messageId,
        senderId: message.senderId.value,
        reporterId: access.by.value,
        reason: reason.value,
        reportedAt: reportedAt.toISOString(),
      }),
    );
    return Result.ok(report.id);
  }

  /**
   * A report of the message was upheld: the message is hidden from both parties, for good. Hiding a message already hidden changes
   * nothing and records nothing, so a report that is delivered twice is no second fact. A message that is not in the conversation is
   * refused: the report named a message of another conversation.
   */
  hide(messageId: string): IResult<undefined> {
    if (!this.#messages.some(each => each.id.value === messageId)) {
      return Result.fail(new NotFoundException('Messaging', 'Message not found'));
    }
    if (this.#hidden.has(messageId)) return Result.ok();
    this.#hidden.add(messageId);
    this.record(MessageHiddenEvent.set({ conversationId: this._id.value, messageId }));
    return Result.ok();
  }

  /**
   * The decision that hid the message was reversed on appeal (ADR 154): it is shown again to both parties. A message not hidden changes
   * nothing and records nothing, so a reversal delivered twice is no second fact; one that is not in the conversation is refused.
   */
  showAgain(messageId: string): IResult<undefined> {
    if (!this.#messages.some(each => each.id.value === messageId)) {
      return Result.fail(new NotFoundException('Messaging', 'Message not found'));
    }
    if (!this.#hidden.has(messageId)) return Result.ok();
    this.#hidden.delete(messageId);
    this.record(MessageShownAgainEvent.set({ conversationId: this._id.value, messageId }));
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
