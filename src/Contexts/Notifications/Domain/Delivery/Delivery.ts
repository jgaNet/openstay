import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NoticeAcceptedEvent, NoticeOwedEvent } from '@Contexts/Notifications/Domain/Delivery/Events/DeliveryEvents';
import { noticeKind, NoticeKind } from '@Contexts/Notifications/Domain/Delivery/NoticeKind';

/** A delivery as it is stored: plain values. The notice's id is the delivery's. */
export interface DeliverySnapshot {
  id: string;
  kind: NoticeKind;
  hostId: string;
  bookingId: string;
  accepted: boolean;
  version: number;
}

/** The body the outside service receives, fixed when the notice is made. */
export interface NoticeBody {
  id: string;
  kind: NoticeKind;
  hostId: string;
  bookingId: string;
}

/**
 * One notice owed to one host, and the attempts to have it accepted. Its id is the notice's id, generated here and
 * kept for every attempt, so the service recognises a notice sent twice. It is owed until accepted, then done.
 */
export class Delivery extends AggregateRoot {
  readonly #kind: NoticeKind;
  readonly #hostId: string;
  readonly #bookingId: string;
  #accepted: boolean;

  private constructor(fields: {
    id: Id;
    version: number;
    kind: NoticeKind;
    hostId: string;
    bookingId: string;
    accepted: boolean;
  }) {
    super(fields.id, fields.version);
    this.#kind = fields.kind;
    this.#hostId = fields.hostId;
    this.#bookingId = fields.bookingId;
    this.#accepted = fields.accepted;
  }

  /** Owes a notice of this kind to this host about this booking, and records that it is owed. */
  static create({ kind, hostId, bookingId }: { kind: string; hostId: string; bookingId: string }): IResult<Delivery> {
    const known = noticeKind(kind);
    if (known.isFailure()) return Result.fail(known.error);

    const delivery = new Delivery({
      id: Id.generate(),
      version: 0,
      kind: known.data,
      hostId,
      bookingId,
      accepted: false,
    });
    delivery.record(NoticeOwedEvent.set(delivery.facts()));
    return Result.ok(delivery);
  }

  static fromSnapshot(snapshot: DeliverySnapshot): Delivery {
    const known = noticeKind(snapshot.kind);
    if (known.isFailure()) throw known.error;
    return new Delivery({ ...snapshot, id: new Id(snapshot.id), kind: known.data });
  }

  get id(): Id {
    return this._id;
  }

  get bookingId(): string {
    return this.#bookingId;
  }

  get accepted(): boolean {
    return this.#accepted;
  }

  /** The body to send, the same for every attempt. */
  body(): NoticeBody {
    return { id: this.id.value, kind: this.#kind, hostId: this.#hostId, bookingId: this.#bookingId };
  }

  /** The service answered 2xx. A notice already accepted stays accepted and records nothing more. */
  accept(): IResult<void> {
    if (this.#accepted) return Result.ok();
    this.#accepted = true;
    this.record(NoticeAcceptedEvent.set(this.facts()));
    return Result.ok();
  }

  toSnapshot(): DeliverySnapshot {
    return {
      id: this.id.value,
      kind: this.#kind,
      hostId: this.#hostId,
      bookingId: this.#bookingId,
      accepted: this.#accepted,
      version: this.version,
    };
  }

  private facts() {
    return { noticeId: this.id.value, kind: this.#kind, hostId: this.#hostId, bookingId: this.#bookingId };
  }
}
