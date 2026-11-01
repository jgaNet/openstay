import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { NoticeAlreadyAccepted } from '@Contexts/Notifications/Domain/Delivery/DeliveryExceptions';
import { NoticeAcceptedEvent, NoticeOwedEvent } from '@Contexts/Notifications/Domain/Delivery/Events/DeliveryEvents';
import { Notice, NOTICE_KINDS, NoticeKind } from '@Contexts/Notifications/Domain/Delivery/Notice';

/**
 * The delay before the first retry after a failed attempt, and before each later one, in milliseconds (ADR 11). The first retry
 * comes within a second of the failure; each later one at most five seconds after the attempt before it. The sender runs
 * every quarter second, which the composition root holds to these numbers.
 */
export const FIRST_RETRY_MS = 500;
export const LATER_RETRY_MS = 4_000;

/** What the database holds of a delivery, as it was last written. */
export interface DeliverySnapshot extends Notice {
  attempts: number;
  lastAttemptAt: string | null;
  nextAttemptAt: string;
  acceptedAt: string | null;
  createdAt: string;
  version: number;
}

/**
 * The attempts to have one notice accepted by the outside service (ADR 11). Its id is the notice's own, and its body is fixed
 * when the notice is owed. It is due at `nextAttemptAt` until the service answers with a 2xx, after which it is done for good.
 * The time is a parameter with a default: the aggregate decides when the next attempt is due from the time it is told an
 * attempt ended, and the sender supplies that time.
 */
export class Delivery extends AggregateRoot {
  readonly kind: NoticeKind;
  readonly hostId: string;
  readonly bookingId: string;
  readonly createdAt: string;
  #attempts: number;
  #lastAttemptAt: string | null;
  #nextAttemptAt: string;
  #acceptedAt: string | null;

  private constructor(state: Omit<DeliverySnapshot, 'id'> & { id: Id }) {
    super(state.id, state.version);
    this.kind = state.kind;
    this.hostId = state.hostId;
    this.bookingId = state.bookingId;
    this.createdAt = state.createdAt;
    this.#attempts = state.attempts;
    this.#lastAttemptAt = state.lastAttemptAt;
    this.#nextAttemptAt = state.nextAttemptAt;
    this.#acceptedAt = state.acceptedAt;
  }

  /** Owes a host one notice of a booking: its id is generated here, and it is due at once (ADR 11). */
  static owe({
    kind,
    hostId,
    bookingId,
    at = new Date().toISOString(),
  }: {
    kind: NoticeKind;
    hostId: string;
    bookingId: string;
    at?: string;
  }): Delivery {
    const delivery = new Delivery({
      id: Id.generate(),
      version: 0,
      kind,
      hostId,
      bookingId,
      attempts: 0,
      lastAttemptAt: null,
      nextAttemptAt: at,
      acceptedAt: null,
      createdAt: at,
    });
    delivery.record(NoticeOwedEvent.set({ noticeId: delivery._id.value, kind, hostId, bookingId }));
    return delivery;
  }

  /** Rebuilds a delivery from storage. It records nothing: what was stored is not a new fact. */
  static fromSnapshot(snapshot: DeliverySnapshot): Delivery {
    if (!NOTICE_KINDS.includes(snapshot.kind)) {
      throw new Error(`A stored notice has an unknown kind: ${snapshot.kind}`);
    }
    return new Delivery({ ...snapshot, id: new Id(snapshot.id) });
  }

  /** The notice as the outside service receives it. */
  get notice(): Notice {
    return { id: this._id.value, kind: this.kind, hostId: this.hostId, bookingId: this.bookingId };
  }

  isAccepted(): boolean {
    return this.#acceptedAt !== null;
  }

  /** Whether an attempt is due at `at`: not accepted yet, and its time to be sent again has come. */
  isDueAt(at: string): boolean {
    return !this.isAccepted() && Date.parse(at) >= Date.parse(this.#nextAttemptAt);
  }

  /** Records the attempt the service accepted at `at`: the notice is done, and the fact is recorded (ADR 11). */
  attemptAccepted(at: string): IResult<void> {
    if (this.isAccepted()) return Result.fail(new NoticeAlreadyAccepted());
    this.#attempts++;
    this.#lastAttemptAt = at;
    this.#acceptedAt = at;
    this.record(
      NoticeAcceptedEvent.set({
        noticeId: this._id.value,
        kind: this.kind,
        hostId: this.hostId,
        bookingId: this.bookingId,
        attempts: this.#attempts,
        at,
      }),
    );
    return Result.ok();
  }

  /** Records an attempt that did not get a 2xx, which ended at `at`: the next one is due after the retry delay (ADR 11). */
  attemptFailed(at: string): IResult<void> {
    if (this.isAccepted()) return Result.fail(new NoticeAlreadyAccepted());
    this.#attempts++;
    this.#lastAttemptAt = at;
    const delay = this.#attempts === 1 ? FIRST_RETRY_MS : LATER_RETRY_MS;
    this.#nextAttemptAt = new Date(Date.parse(at) + delay).toISOString();
    return Result.ok();
  }

  toSnapshot(): DeliverySnapshot {
    return {
      id: this._id.value,
      kind: this.kind,
      hostId: this.hostId,
      bookingId: this.bookingId,
      attempts: this.#attempts,
      lastAttemptAt: this.#lastAttemptAt,
      nextAttemptAt: this.#nextAttemptAt,
      acceptedAt: this.#acceptedAt,
      createdAt: this.createdAt,
      version: this.version,
    };
  }
}
