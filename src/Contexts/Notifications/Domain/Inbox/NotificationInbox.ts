import { AggregateRoot, Id } from '@Architecture/Domain';

import { NotificationsReadEvent } from './NotificationInboxEvents';

/** Where an account stopped reading: the last notice it has seen, and that notice's place in its list. */
export interface ReadMark {
  noticeId: string;
  position: number;
}

/** The inbox of one account as it is kept: how far it has read. */
export interface NotificationInboxSnapshot {
  id: string;
  accountId: string;
  readUpTo: ReadMark | null;
  version: number;
}

/**
 * The notifications inbox of one account: the notices owed to it, in the order they were owed, read up to a mark. Every notice after the
 * mark is new; reading marks a notice and every one before it. The mark only moves forward: a page opened earlier that marks an older
 * notice does not make a later one new again.
 *
 * The inbox is kept per account; an account that has read nothing has no mark, and is not stored until it reads.
 */
export class NotificationInbox extends AggregateRoot {
  readonly #accountId: string;
  #readUpTo: ReadMark | null;

  private constructor(id: Id, version: number, accountId: string, readUpTo: ReadMark | null) {
    super(id, version);
    this.#accountId = accountId;
    this.#readUpTo = readUpTo;
  }

  /** The inbox of an account that has read nothing yet. It generates its own id. */
  static openFor(accountId: string): NotificationInbox {
    return new NotificationInbox(Id.generate(), 0, accountId, null);
  }

  /** Rebuilds the inbox from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: NotificationInboxSnapshot): NotificationInbox {
    const { id, version, accountId, readUpTo } = snapshot;
    if (readUpTo && (!readUpTo.noticeId || !Number.isInteger(readUpTo.position))) {
      throw new Error(`Corrupted notifications inbox ${id}`);
    }
    return new NotificationInbox(new Id(id), version, accountId, readUpTo ? { ...readUpTo } : null);
  }

  /**
   * The account has read up to `mark`: that notice and every one owed before it. A mark at or before the one kept changes nothing and
   * records nothing.
   */
  readUpTo(mark: ReadMark): void {
    if (this.#readUpTo && mark.position <= this.#readUpTo.position) return;
    this.#readUpTo = { ...mark };
    this.record(NotificationsReadEvent.set({ accountId: this.#accountId, upTo: mark.noticeId }));
  }

  /** Whether the notice at `position` is new to this account. */
  isUnread(position: number): boolean {
    return !this.#readUpTo || position > this.#readUpTo.position;
  }

  get accountId(): string {
    return this.#accountId;
  }

  toSnapshot(): NotificationInboxSnapshot {
    return {
      id: this._id.value,
      accountId: this.#accountId,
      readUpTo: this.#readUpTo ? { ...this.#readUpTo } : null,
      version: this.version,
    };
  }
}
