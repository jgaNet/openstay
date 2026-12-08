import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { MessageText } from '@Contexts/Messaging/Domain/Conversation/MessageText';

import { Audience } from './Audience';
import { BroadcastSentEvent } from './BroadcastEvents';
import { NoRecipients, UnknownRecipients } from './BroadcastExceptions';

export interface BroadcastSnapshot {
  id: string;
  adminId: string;
  kind: string;
  accountIds: string[];
  recipients: string[];
  text: string;
  sentAt: string;
  version: number;
}

/**
 * An administrator's one message to an audience (ADR 133), as the decision it is: whom they chose, the accounts that held when it was
 * sent, and the text. It is written once and never changed; the message itself is written in the team conversation of each recipient.
 */
export class Broadcast extends AggregateRoot {
  readonly #adminId: Id;
  readonly #audience: Audience;
  readonly #recipients: string[];
  readonly #text: MessageText;
  readonly #sentAt: Date;

  private constructor(
    id: Id,
    adminId: Id,
    audience: Audience,
    recipients: string[],
    text: MessageText,
    sentAt: Date,
    version: number,
  ) {
    super(id, version);
    this.#adminId = adminId;
    this.#audience = audience;
    this.#recipients = recipients;
    this.#text = text;
    this.#sentAt = sentAt;
  }

  /**
   * The administrator sends `text` to `audience`, which held `recipients` (open accounts) when it was read. A chosen account that is
   * not among them is refused by id; an audience that holds nobody is refused.
   */
  static toAudience(input: {
    by: Id;
    audience: Audience;
    recipients: string[];
    text: MessageText;
    sentAt: Date;
  }): IResult<Broadcast> {
    const recipients = [...new Set(input.recipients)];
    if (input.audience.kind === 'accounts') {
      const unknown = input.audience.accountIds.filter(id => !recipients.includes(id));
      if (unknown.length) return Result.fail(new UnknownRecipients(unknown));
    }
    if (!recipients.length) return Result.fail(new NoRecipients(input.audience.kind));

    const broadcast = new Broadcast(Id.generate(), input.by, input.audience, recipients, input.text, input.sentAt, 0);
    broadcast.record(
      BroadcastSentEvent.set({
        broadcastId: broadcast._id.value,
        adminId: input.by.value,
        kind: input.audience.kind,
        accountIds: input.audience.accountIds,
        recipients: recipients.length,
        text: input.text.value,
        sentAt: input.sentAt.toISOString(),
      }),
    );
    return Result.ok(broadcast);
  }

  /** Rebuilds a broadcast from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: BroadcastSnapshot): Broadcast {
    const audience = Audience.create({ kind: snapshot.kind, accountIds: snapshot.accountIds });
    const text = MessageText.create(snapshot.text);
    if (audience.isFailure() || text.isFailure()) throw new Error(`Broadcast ${snapshot.id} is corrupted`);
    return new Broadcast(
      new Id(snapshot.id),
      new Id(snapshot.adminId),
      audience.data,
      [...snapshot.recipients],
      text.data,
      new Date(snapshot.sentAt),
      snapshot.version,
    );
  }

  /** The accounts it is written to: the recipients, each once. */
  get recipients(): string[] {
    return [...this.#recipients];
  }

  get text(): MessageText {
    return this.#text;
  }

  get sentAt(): Date {
    return this.#sentAt;
  }

  get adminId(): Id {
    return this.#adminId;
  }

  toSnapshot(): BroadcastSnapshot {
    return {
      id: this._id.value,
      adminId: this.#adminId.value,
      kind: this.#audience.kind,
      accountIds: this.#audience.accountIds,
      recipients: [...this.#recipients],
      text: this.#text.value,
      sentAt: this.#sentAt.toISOString(),
      version: this.version,
    };
  }
}
