import { Id } from '@Architecture/Domain';

/**
 * Why a refund is owed: the cancellation of a booking or its lapse, which OpenStay owes on its own (ADR 34, ADR 35), or a host's own
 * refund of part of a paid booking, which the host asks for (ADR 36).
 */
export type RefundKind = 'cancellation' | 'lapse' | 'host';

/**
 * Where a refund stands: `owed` until OpenStay has asked the provider, `requested` while the provider holds it pending, and
 * `refunded` once the provider says so. A refund the provider refused or failed is owed again (ADR 34).
 */
export type RefundStatus = 'owed' | 'requested' | 'refunded';

/** What the database holds of one refund of a payment, as it was last written. */
export interface RefundSnapshot {
  id: string;
  kind: RefundKind;
  amount: number;
  reason: string;
  /** The account that refunded, or null for a refund OpenStay owes on its own (ADR 36). */
  by: string | null;
  status: RefundStatus;
  /** The provider's id of the refund asked for, or null before one was asked. */
  providerRefundId: string | null;
  /** How many times the provider was asked: the key of the next ask is the next number (ADR 34). */
  attempts: number;
  /** When the refund was owed, as an ISO time. */
  at: string;
}

/**
 * A refund of a payment (ADR 34, ADR 35, ADR 36): money going back to the traveller, one of several a payment may have, each with its
 * own amount, reason and provider id. The payment decides what may be refunded; the refund only keeps its own state.
 */
export class Refund {
  readonly id: string;
  readonly kind: RefundKind;
  readonly amount: number;
  readonly reason: string;
  readonly by: string | null;
  readonly at: string;
  #status: RefundStatus;
  #providerRefundId: string | null;
  #attempts: number;

  constructor(snapshot: RefundSnapshot) {
    this.id = snapshot.id;
    this.kind = snapshot.kind;
    this.amount = snapshot.amount;
    this.reason = snapshot.reason;
    this.by = snapshot.by;
    this.at = snapshot.at;
    this.#status = snapshot.status;
    this.#providerRefundId = snapshot.providerRefundId;
    this.#attempts = snapshot.attempts;
  }

  /** A refund owed now, not yet asked of the provider: its id is generated here, as the aggregate's identity. */
  static owed({
    kind,
    amount,
    reason,
    by,
    at,
  }: {
    kind: RefundKind;
    amount: number;
    reason: string;
    by: string | null;
    at: string;
  }): Refund {
    return new Refund({
      id: Id.generate().value,
      kind,
      amount,
      reason,
      by,
      status: 'owed',
      providerRefundId: null,
      attempts: 0,
      at,
    });
  }

  get status(): RefundStatus {
    return this.#status;
  }

  get providerRefundId(): string | null {
    return this.#providerRefundId;
  }

  /** The number the next ask of the provider for this refund is made under (its idempotency key), counting every ask. */
  nextAttempt(): number {
    return this.#attempts + 1;
  }

  /** The provider refused the ask: the refund stays owed, and the ask is counted. */
  refused(): void {
    this.#attempts += 1;
  }

  /** The provider accepted the ask and holds the refund pending, at its id. */
  requested(providerRefundId: string): void {
    this.#status = 'requested';
    this.#providerRefundId = providerRefundId;
    this.#attempts += 1;
  }

  /** The provider says the refund succeeded: the money went back. */
  succeeded(): void {
    this.#status = 'refunded';
  }

  /** The provider says the refund failed: it is owed again, and asked for again. */
  failed(): void {
    this.#status = 'owed';
    this.#providerRefundId = null;
  }

  toSnapshot(): RefundSnapshot {
    return {
      id: this.id,
      kind: this.kind,
      amount: this.amount,
      reason: this.reason,
      by: this.by,
      status: this.#status,
      providerRefundId: this.#providerRefundId,
      attempts: this.#attempts,
      at: this.at,
    };
  }
}
