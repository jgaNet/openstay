import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NoticeAcceptedEvent, NoticeOwedEvent } from '@Contexts/Notifications/Domain/Delivery/Events/DeliveryEvents';
import { NoticeAlreadyAccepted, UnknownNoticeKind } from '@Contexts/Notifications/Domain/Delivery/DeliveryExceptions';

export const NOTICE_KINDS = ['booking-confirmed', 'booking-requested'] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

/** The body sent to the service, fixed when the notice is owed: the same at every attempt. */
export interface Notice {
  id: string;
  kind: NoticeKind;
  hostId: string;
  bookingId: string;
}

/** What the repository stores of a delivery, and rebuilds it from. */
export interface DeliverySnapshot {
  id: string;
  kind: string;
  hostId: string;
  bookingId: string;
  owedAt: string;
  attempts: number;
  nextAttemptAt: string | null;
  acceptedAt: string | null;
  version: number;
}

/**
 * How long after a refused attempt ended the next one is due, in milliseconds, by the number of attempts
 * made (storm notify-the-host): the first retry within a second, every later one within five seconds,
 * with room left for the sender's tick.
 */
export const RETRY_AFTER_MS = [500, 1000, 2000, 4000];

function retryAfter(attempts: number): number {
  return RETRY_AFTER_MS[Math.min(attempts, RETRY_AFTER_MS.length) - 1];
}

/**
 * A notice owed to a host, and its delivery (storm hot spot: a Delivery per notice). Its body is fixed
 * when it is owed; it is due at once, then again after each refusal, until the service accepts it, after
 * which it is never due again. Its id is the notice's id, so the service recognises a notice sent twice.
 */
export class Delivery extends AggregateRoot {
  private constructor(
    id: Id,
    readonly kind: NoticeKind,
    readonly hostId: string,
    readonly bookingId: string,
    readonly owedAt: Date,
    private _attempts: number,
    private _nextAttemptAt: Date | null,
    private _acceptedAt: Date | null,
    version: number,
  ) {
    super(id, version);
  }

  /** A host is owed a notice of a new booking or request; it is due at once. */
  static owe(
    { kind, hostId, bookingId }: { kind: string; hostId: string; bookingId: string },
    at: Date = new Date(),
  ): IResult<Delivery> {
    if (!isKind(kind)) return Result.fail(new UnknownNoticeKind(kind));
    const delivery = new Delivery(Id.generate(), kind, hostId, bookingId, at, 0, at, null, 0);
    delivery.record(
      NoticeOwedEvent.set({ deliveryId: delivery._id.value, kind, hostId, bookingId, owedAt: at.toISOString() }),
    );
    return Result.ok(delivery);
  }

  static fromSnapshot(s: DeliverySnapshot): Delivery {
    if (!isKind(s.kind)) throw new Error(`Delivery ${s.id} has an unknown kind ${s.kind}`);
    return new Delivery(
      new Id(s.id),
      s.kind,
      s.hostId,
      s.bookingId,
      new Date(s.owedAt),
      s.attempts,
      s.nextAttemptAt ? new Date(s.nextAttemptAt) : null,
      s.acceptedAt ? new Date(s.acceptedAt) : null,
      s.version,
    );
  }

  get notice(): Notice {
    return { id: this._id.value, kind: this.kind, hostId: this.hostId, bookingId: this.bookingId };
  }

  get attempts(): number {
    return this._attempts;
  }

  get accepted(): boolean {
    return this._acceptedAt !== null;
  }

  /** Whether an attempt is due at `at`: never once accepted. */
  isDueAt(at: Date): boolean {
    return this._nextAttemptAt !== null && this._nextAttemptAt.getTime() <= at.getTime();
  }

  /** The service accepted the notice, in an attempt that ended at `at`. */
  accept(at: Date = new Date()): IResult<void> {
    if (this.accepted) return Result.fail(new NoticeAlreadyAccepted(this._id.value));
    this._attempts += 1;
    this._acceptedAt = at;
    this._nextAttemptAt = null;
    this.record(
      NoticeAcceptedEvent.set({
        deliveryId: this._id.value,
        bookingId: this.bookingId,
        attempts: this._attempts,
        acceptedAt: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /** The service refused the notice, or did not answer in time, in an attempt that ended at `at`. */
  refused(at: Date = new Date()): IResult<void> {
    if (this.accepted) return Result.fail(new NoticeAlreadyAccepted(this._id.value));
    this._attempts += 1;
    this._nextAttemptAt = new Date(at.getTime() + retryAfter(this._attempts));
    return Result.ok();
  }

  toSnapshot(): DeliverySnapshot {
    return {
      id: this._id.value,
      kind: this.kind,
      hostId: this.hostId,
      bookingId: this.bookingId,
      owedAt: this.owedAt.toISOString(),
      attempts: this._attempts,
      nextAttemptAt: this._nextAttemptAt?.toISOString() ?? null,
      acceptedAt: this._acceptedAt?.toISOString() ?? null,
      version: this.version,
    };
  }
}

function isKind(kind: string): kind is NoticeKind {
  return (NOTICE_KINDS as readonly string[]).includes(kind);
}
