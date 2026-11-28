import { AggregateRoot, Id } from '@Architecture/Domain';

/** The window of one account in one conversation: when it was last sent a notice, and which message last decided it. */
export interface NoticeWindowSnapshot {
  id: string;
  accountId: string;
  conversationId: string;
  lastNoticedAt: string | null;
  lastMessageId: string | null;
  version: number;
}

/**
 * The notices an account has been sent about a conversation, kept as one window: after a notice, the new messages of
 * the conversation send nothing for the window's length, counted from that notice. Messaging's decision that Notifications keeps
 * it is docs/adr/0057-a-sent-message-is-announced-to-notifications-which-owes-the-notices.md. Each account and each conversation
 * has a window of its own.
 */
export class NoticeWindow extends AggregateRoot {
  readonly #accountId: string;
  readonly #conversationId: string;
  #lastNoticedAt: string | null;
  #lastMessageId: string | null;

  private constructor(id: Id, snapshot: Omit<NoticeWindowSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#accountId = snapshot.accountId;
    this.#conversationId = snapshot.conversationId;
    this.#lastNoticedAt = snapshot.lastNoticedAt;
    this.#lastMessageId = snapshot.lastMessageId;
  }

  /** Opens the window of an account in a conversation, where nothing has been noticed yet. It generates its own id. */
  static open(accountId: string, conversationId: string): NoticeWindow {
    return new NoticeWindow(Id.generate(), { accountId, conversationId, lastNoticedAt: null, lastMessageId: null }, 0);
  }

  /** Rebuilds a window from storage. */
  static fromSnapshot(snapshot: NoticeWindowSnapshot): NoticeWindow {
    const { id, version, ...fields } = snapshot;
    return new NoticeWindow(new Id(id), fields, version);
  }

  /**
   * Decides a new message of the conversation for this account: true when the account is owed a notice for it, which
   * then opens the window from `at`. A message the window has already decided is not decided again, so a fact a crash
   * made to arrive twice owes nothing new. Time is a parameter: the same window and the same moment give the same answer.
   */
  admit(messageId: string, windowSeconds: number, at: Date = new Date()): boolean {
    if (this.#lastMessageId === messageId) return false;
    this.#lastMessageId = messageId;

    const open = this.#lastNoticedAt === null || at.getTime() - Date.parse(this.#lastNoticedAt) >= windowSeconds * 1000;
    if (!open) return false;

    this.#lastNoticedAt = at.toISOString();
    return true;
  }

  get accountId(): string {
    return this.#accountId;
  }

  get conversationId(): string {
    return this.#conversationId;
  }

  toSnapshot(): NoticeWindowSnapshot {
    return {
      id: this._id.value,
      accountId: this.#accountId,
      conversationId: this.#conversationId,
      lastNoticedAt: this.#lastNoticedAt,
      lastMessageId: this.#lastMessageId,
      version: this.version,
    };
  }
}
