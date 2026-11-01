import { AggregateRoot, Id } from '@Architecture/Domain';

import { NoticeKind, NoticeSnapshot } from './DTOs';
import { NoticeAcceptedEvent, NoticeOwedEvent } from './NoticeEvents';

/**
 * One message owed to one host about one booking, delivered until the outside service accepts it (the Delivery of the
 * notice is its acceptance). Its body is fixed when it is made, so every attempt sends the same notice under the same id,
 * and the service can recognise a repeat (docs/adr/0012-a-booking-owes-its-host-one-notice-sent-until-accepted.md).
 */
export class Notice extends AggregateRoot {
  readonly #kind: NoticeKind;
  readonly #hostId: string;
  readonly #bookingId: string;
  #acceptedAt: string | null;

  private constructor(id: Id, fields: Omit<NoticeSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#kind = fields.kind;
    this.#hostId = fields.hostId;
    this.#bookingId = fields.bookingId;
    this.#acceptedAt = fields.acceptedAt;
  }

  /** Makes a notice owed: it generates its own id and records that it is owed. */
  static create(owed: { kind: NoticeKind; hostId: string; bookingId: string }): Notice {
    const notice = new Notice(Id.generate(), { ...owed, acceptedAt: null }, 0);
    notice.record(
      NoticeOwedEvent.set({
        noticeId: notice._id.value,
        kind: owed.kind,
        hostId: owed.hostId,
        bookingId: owed.bookingId,
      }),
    );
    return notice;
  }

  /** Rebuilds a notice from storage. It records nothing: a stored notice is not a new fact. */
  static fromSnapshot(snapshot: NoticeSnapshot): Notice {
    const { id, version, ...fields } = snapshot;
    return new Notice(new Id(id), fields, version);
  }

  /** The service accepted it. Accepting twice is nothing new: the first acceptance is the one recorded. */
  accept(at: Date = new Date()): void {
    if (this.#acceptedAt !== null) return;
    this.#acceptedAt = at.toISOString();
    this.record(NoticeAcceptedEvent.set({ noticeId: this._id.value, bookingId: this.#bookingId }));
  }

  get isAccepted(): boolean {
    return this.#acceptedAt !== null;
  }

  get kind(): NoticeKind {
    return this.#kind;
  }

  get hostId(): string {
    return this.#hostId;
  }

  get bookingId(): string {
    return this.#bookingId;
  }

  toSnapshot(): NoticeSnapshot {
    return {
      id: this._id.value,
      kind: this.#kind,
      hostId: this.#hostId,
      bookingId: this.#bookingId,
      acceptedAt: this.#acceptedAt,
      version: this.version,
    };
  }
}
