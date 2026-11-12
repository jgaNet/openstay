import { AggregateRoot, Id } from '@Architecture/Domain';

import { NoticeBody, NoticeSnapshot } from './DTOs';
import { NoticeAcceptedEvent, NoticeOwedEvent } from './NoticeEvents';

/**
 * One message owed to one person, delivered until the outside service accepts it (the Delivery of the notice is its
 * acceptance). Its body is fixed when it is made, so every attempt sends the same notice under the same id, and the
 * service can recognise a repeat (docs/adr/0012-a-booking-owes-its-host-one-notice-sent-until-accepted.md).
 */
export class Notice extends AggregateRoot {
  readonly #body: NoticeBody;
  #acceptedAt: string | null;

  private constructor(id: Id, body: NoticeBody, acceptedAt: string | null, version: number) {
    super(id, version);
    this.#body = body;
    this.#acceptedAt = acceptedAt;
  }

  /**
   * Makes a notice owed and records that it is owed. A notice about a thing made in another context takes that thing's id
   * (the email verification notice takes its request's id, so a redelivered request owes one notice); any other notice
   * generates its own id.
   */
  static create(input: NoticeBody & { id?: string }): Notice {
    const { id, ...fields } = input;
    const body = { ...fields } as NoticeBody;
    const notice = new Notice(id ? new Id(id) : Id.generate(), body, null, 0);
    notice.record(NoticeOwedEvent.set({ noticeId: notice._id.value, body: { ...body } }));
    return notice;
  }

  /** Rebuilds a notice from storage. It records nothing: a stored notice is not a new fact. */
  static fromSnapshot(snapshot: NoticeSnapshot): Notice {
    const { id, acceptedAt, version, ...body } = snapshot;
    return new Notice(new Id(id), body as NoticeBody, acceptedAt, version);
  }

  /** The service accepted it. Accepting twice is nothing new: the first acceptance is the one recorded. */
  accept(at: Date = new Date()): void {
    if (this.#acceptedAt !== null) return;
    this.#acceptedAt = at.toISOString();
    this.record(NoticeAcceptedEvent.set({ noticeId: this._id.value }));
  }

  get isAccepted(): boolean {
    return this.#acceptedAt !== null;
  }

  /** What the notice says, as a copy: the fields the service receives after the id. */
  get body(): NoticeBody {
    return { ...this.#body };
  }

  toSnapshot(): NoticeSnapshot {
    return {
      id: this._id.value,
      ...this.#body,
      acceptedAt: this.#acceptedAt,
      version: this.version,
    } as NoticeSnapshot;
  }
}
