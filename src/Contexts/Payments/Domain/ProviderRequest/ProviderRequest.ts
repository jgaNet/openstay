import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ProviderRequestReleasedEvent } from './ProviderRequestEvents';
import { ProviderRequestNotHeld } from './ProviderRequestExceptions';

/** What a request to the provider's last attempt left, as the journal keeps it (ADR 206). */
export type ProviderRequestOutcome =
  'sending' | 'succeeded' | 'refused' | 'unreachable' | 'ambiguous' | 'held' | 'released';

export interface ProviderRequestSnapshot {
  key: string;
  version: number;
  outcome: ProviderRequestOutcome;
  /** Whether it is held: no certain answer, and first sent more than 23 hours ago (the journal says it, on the provider's clock). */
  held: boolean;
  releasedBy: string | null;
  releasedAt: string | null;
}

/**
 * A request sent to the payment provider under an idempotency key (ADR 206). The client journals each one beside any transaction; one
 * still with no certain answer 23 hours after it was first sent is held, since the provider forgets a key after 24 hours and sending it
 * again could move money twice. An administrator who saw at the provider that it did nothing releases it, and it may be sent again.
 * Its identity is its key, given by the request: the aggregate is only ever read from the journal, never created here.
 */
export class ProviderRequest extends AggregateRoot {
  readonly #key: string;
  #outcome: ProviderRequestOutcome;
  #held: boolean;
  #releasedBy: string | null;
  #releasedAt: string | null;

  private constructor(snapshot: ProviderRequestSnapshot) {
    super(new Id(snapshot.key), snapshot.version);
    this.#key = snapshot.key;
    this.#outcome = snapshot.outcome;
    this.#held = snapshot.held;
    this.#releasedBy = snapshot.releasedBy;
    this.#releasedAt = snapshot.releasedAt;
  }

  static fromSnapshot(snapshot: ProviderRequestSnapshot): ProviderRequest {
    if (typeof snapshot.key !== 'string' || snapshot.key.length === 0) {
      throw new Error('A provider request is read with its key');
    }
    return new ProviderRequest(snapshot);
  }

  /** Released by an administrator, when it is held: it may then be sent again under its key. */
  releaseHeld(decision: { adminId: string; at: Date }): IResult<undefined> {
    if (!this.#held) return Result.fail(new ProviderRequestNotHeld(this.#key));
    const at = decision.at.toISOString();
    this.#outcome = 'released';
    this.#held = false;
    this.#releasedBy = decision.adminId;
    this.#releasedAt = at;
    this.record(ProviderRequestReleasedEvent.set({ key: this.#key, adminId: decision.adminId, at }));
    return Result.ok();
  }

  toSnapshot(): ProviderRequestSnapshot {
    return {
      key: this.#key,
      version: this.version,
      outcome: this.#outcome,
      held: this.#held,
      releasedBy: this.#releasedBy,
      releasedAt: this.#releasedAt,
    };
  }
}
