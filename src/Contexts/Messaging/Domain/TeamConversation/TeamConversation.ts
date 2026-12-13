import { AggregateRoot, Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { MessageText } from '@Contexts/Messaging/Domain/Conversation/MessageText';

import { TeamConversationReadEvent, TeamMessageSentEvent } from './TeamConversationEvents';

export interface TeamMessageSnapshot {
  id: string;
  senderId: string;
  fromTeam: boolean;
  text: string;
  sentAt: string;
}

export interface TeamConversationSnapshot {
  id: string;
  accountId: string;
  messages: TeamMessageSnapshot[];
  /** The last message the account marked read, or null. */
  accountReadThrough: string | null;
  /** The last message an administrator marked read for the team, or null. */
  teamReadThrough: string | null;
  version: number;
}

/** Who writes or reads: an account, as itself, or an administrator, as the team. */
export interface TeamSide {
  by: Id;
  asTeam: boolean;
}

type TeamMessage = { id: Id; senderId: Id; fromTeam: boolean; text: MessageText; sentAt: Date };

/**
 * An account's conversation with the Port Ouvert team (ADR 133): one per account. The account writes in it as itself, and every
 * administrator as the team; the account reads the team's messages without knowing which administrator wrote them. Each side marks
 * it read for itself: an administrator for the whole team. Anyone else is refused as for a conversation that is not there.
 */
export class TeamConversation extends AggregateRoot {
  readonly #accountId: Id;
  readonly #messages: TeamMessage[];
  #accountReadThrough: string | null;
  #teamReadThrough: string | null;

  private constructor(
    id: Id,
    accountId: Id,
    messages: TeamMessage[],
    accountReadThrough: string | null,
    teamReadThrough: string | null,
    version: number,
  ) {
    super(id, version);
    this.#accountId = accountId;
    this.#messages = messages;
    this.#accountReadThrough = accountReadThrough;
    this.#teamReadThrough = teamReadThrough;
  }

  /** The first message of the conversation, written by the account or by the team: the conversation exists from then on. */
  static open(input: { account: Id; side: TeamSide; text: MessageText; sentAt: Date }): IResult<TeamConversation> {
    const conversation = new TeamConversation(Id.generate(), input.account, [], null, null, 0);
    const written = conversation.write(input.side, input.text, input.sentAt);
    if (written.isFailure()) return Result.fail(written.error);
    return Result.ok(conversation);
  }

  /** Rebuilds a conversation from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: TeamConversationSnapshot): TeamConversation {
    const messages = snapshot.messages.map(each => {
      const text = MessageText.create(each.text);
      if (text.isFailure()) throw new Error(`Team conversation ${snapshot.id} holds an invalid message ${each.id}`);
      return {
        id: new Id(each.id),
        senderId: new Id(each.senderId),
        fromTeam: each.fromTeam,
        text: text.data,
        sentAt: new Date(each.sentAt),
      };
    });
    return new TeamConversation(
      new Id(snapshot.id),
      new Id(snapshot.accountId),
      messages,
      snapshot.accountReadThrough,
      snapshot.teamReadThrough,
      snapshot.version,
    );
  }

  get accountId(): Id {
    return this.#accountId;
  }

  toSnapshot(): TeamConversationSnapshot {
    return {
      id: this._id.value,
      accountId: this.#accountId.value,
      messages: this.#messages.map(each => ({
        id: each.id.value,
        senderId: each.senderId.value,
        fromTeam: each.fromTeam,
        text: each.text.value,
        sentAt: each.sentAt.toISOString(),
      })),
      accountReadThrough: this.#accountReadThrough,
      teamReadThrough: this.#teamReadThrough,
      version: this.version,
    };
  }

  /** The account reads its own conversation; the team reads every one. */
  canBeReadBy(side: TeamSide): boolean {
    return side.asTeam || side.by.equals(this.#accountId);
  }

  /** The account or the team writes a message; anyone else is refused as for a conversation that is not there. */
  write(side: TeamSide, text: MessageText, sentAt: Date): IResult<string> {
    if (!this.canBeReadBy(side)) return Result.fail(new TeamConversationNotVisible());
    const message: TeamMessage = { id: Id.generate(), senderId: side.by, fromTeam: side.asTeam, text, sentAt };
    this.#messages.push(message);
    this.record(
      TeamMessageSentEvent.set({
        conversationId: this._id.value,
        messageId: message.id.value,
        accountId: this.#accountId.value,
        senderId: side.by.value,
        fromTeam: side.asTeam,
        sentAt: sentAt.toISOString(),
      }),
    );
    return Result.ok(message.id.value);
  }

  /**
   * The account marks the conversation read for itself, an administrator for the team: every message so far is read for that side, and
   * a message sent after it is unread again. Anyone else is refused as for a conversation that is not there.
   */
  readBy(side: TeamSide): IResult<undefined> {
    if (!this.canBeReadBy(side)) return Result.fail(new TeamConversationNotVisible());
    const last = this.#messages[this.#messages.length - 1];
    if (!last) return Result.ok();
    if (side.asTeam) this.#teamReadThrough = last.id.value;
    else this.#accountReadThrough = last.id.value;
    this.record(
      TeamConversationReadEvent.set({ conversationId: this._id.value, readerId: side.by.value, asTeam: side.asTeam }),
    );
    return Result.ok();
  }
}

/** A team conversation that is not there, or not the caller's to read. */
export class TeamConversationNotVisible extends NotFoundException {
  constructor() {
    super('Messaging', 'Conversation not found');
  }
}
