import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { PayoutsPausedEvent, PayoutsResumedEvent } from './PayoutPauseEvents';
import { InvalidPauseReason, PayoutsAlreadyPaused, PayoutsNotPaused } from './PayoutPauseExceptions';

const MAX_REASON = 500;

export interface PayoutPauseSnapshot {
  id: string;
  version: number;
  paused: boolean;
  since: string | null;
  reason: string | null;
}

/**
 * Whether Port Ouvert's payouts are paused (feature 100): one fact for every server, kept in Payments' store. An administrator pauses
 * them with a reason of 1 to 500 characters, and resumes them later; pausing while paused and resuming while not paused are refused as
 * failed Results. The sweep reads it in its own transaction and sends nothing to the provider while it holds.
 */
export class PayoutPause extends AggregateRoot {
  #paused: boolean;
  #since: string | null;
  #reason: string | null;

  private constructor(id: Id, version: number, paused: boolean, since: string | null, reason: string | null) {
    super(id, version);
    this.#paused = paused;
    this.#since = since;
    this.#reason = reason;
  }

  /** The state before anyone ever paused: not paused, at version 0. It records nothing. */
  static initial(): PayoutPause {
    return new PayoutPause(Id.generate(), 0, false, null, null);
  }

  /** Rebuilds the fact from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: PayoutPauseSnapshot): PayoutPause {
    return new PayoutPause(new Id(snapshot.id), snapshot.version, snapshot.paused, snapshot.since, snapshot.reason);
  }

  /** Pauses every payout, at `at`, and records that it did. */
  pause(decision: { reason: unknown; adminId: string; at: string }): IResult<PayoutPause> {
    if (this.#paused) return Result.fail(new PayoutsAlreadyPaused());
    const { reason } = decision;
    if (typeof reason !== 'string' || [...reason].length < 1 || [...reason].length > MAX_REASON) {
      return Result.fail(new InvalidPauseReason());
    }

    this.#paused = true;
    this.#since = decision.at;
    this.#reason = reason;
    this.record(PayoutsPausedEvent.set({ reason, adminId: decision.adminId, at: decision.at }));
    return Result.ok(this);
  }

  /** Resumes the payouts, at `at`, and records that it did. */
  resume(decision: { adminId: string; at: string }): IResult<PayoutPause> {
    if (!this.#paused) return Result.fail(new PayoutsNotPaused());

    this.#paused = false;
    this.#since = null;
    this.#reason = null;
    this.record(PayoutsResumedEvent.set({ adminId: decision.adminId, at: decision.at }));
    return Result.ok(this);
  }

  get paused(): boolean {
    return this.#paused;
  }

  toSnapshot(): PayoutPauseSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      paused: this.#paused,
      since: this.#since,
      reason: this.#reason,
    };
  }
}
