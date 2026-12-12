import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  DepositCapturedEvent,
  DepositClaimedEvent,
  DepositHeldEvent,
  DepositHoldFailedEvent,
  DepositReleasedEvent,
  DepositRequestedEvent,
  DepositWaivedEvent,
} from './DepositEvents';
import { DepositHoldNotFailed, NotTheDepositTraveller } from './DepositExceptions';
import { DepositStatus, DepositView } from './DepositReadModels';

/** A deposit is released this many days after the event's end, unless a damage was declared against it (the event-venues storm). */
export const RELEASE_AFTER_DAYS = 3;
/** A provider holds an amount on a card this many days at most: a deposit still claimed then is released, as the provider would. */
export const HOLD_LASTS_DAYS = 7;

export interface DepositSnapshot {
  id: string;
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  amount: number;
  currency: string;
  /** The event's first day and the day it ends, YYYY-MM-DD. */
  startsOn: string;
  endsOn: string;
  status: DepositStatus;
  /** The provider's hold, once one was made; null before. */
  holdId: string | null;
  /** How many times a hold was asked of the provider: each asking has its own key. */
  attempts: number;
  /** When the hold was made, an ISO instant; null while none holds. */
  heldAt: string | null;
  failure: string | null;
  /** The damage claim declared against it, by its id in Support; null while none was. */
  claimId: string | null;
  captured: number | null;
  /** When what was taken was paid to the host, an ISO instant; null until then. */
  paidOutAt: string | null;
  version: number;
}

/** The provider's answer to a hold, as the deposit reads it. */
export interface HoldAnswer {
  id: string;
  amount: number;
  currency: string;
  reference: string;
  status: string;
  reason?: string;
}

/**
 * An event venue's deposit (the event-venues storm): asked when its booking is accepted, held on the traveller's verified card the day
 * before the event, released three days after its end unless its host declared a damage, which an administrator decides; the amount
 * decided is taken from it and paid to the host, the rest let go of. A hold the card refuses may be asked again by the traveller, with
 * another card, or waived by the host. Its id is born here; the booking it is for is its natural key.
 */
export class Deposit extends AggregateRoot {
  #s: Omit<DepositSnapshot, 'id' | 'version'>;

  private constructor(id: Id, version: number, snapshot: Omit<DepositSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#s = snapshot;
  }

  /** The reference the provider holds it under: the booking's, as `deposit:<booking id>`. */
  static referenceOf(bookingId: string): string {
    return `deposit:${bookingId}`;
  }

  /** Asks for the deposit of an accepted booking. An amount of 0 or less asks none: the venue asked no deposit. */
  static requestDeposit(input: {
    bookingId: string;
    listingId: string;
    travellerId: string;
    hostId: string;
    amount: number;
    currency: string;
    startsOn: string;
    endsOn: string;
  }): IResult<Deposit | null> {
    if (!Number.isInteger(input.amount) || input.amount <= 0) return Result.ok(null);
    const deposit = new Deposit(Id.generate(), 0, {
      ...input,
      status: 'requested',
      holdId: null,
      attempts: 0,
      heldAt: null,
      failure: null,
      claimId: null,
      captured: null,
      paidOutAt: null,
    });
    deposit.record(DepositRequestedEvent.set({ ...deposit.#fact(), holdOn: deposit.holdOn }));
    return Result.ok(deposit);
  }

  /** Rebuilds a deposit from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: DepositSnapshot): Deposit {
    const { id, version, ...rest } = snapshot;
    if (!Number.isInteger(rest.amount) || rest.amount < 1) throw new Error(`Corrupted deposit ${id}`);
    return new Deposit(new Id(id), version, rest);
  }

  /** The day it is held on: the day before the event. */
  get holdOn(): string {
    return shift(this.#s.startsOn, -1);
  }

  /** The day it is let go of when no damage is declared: three days after the event's end. */
  get releaseOn(): string {
    return shift(this.#s.endsOn, RELEASE_AFTER_DAYS);
  }

  /** The key of the next asking of a hold: per booking and per asking, so that an asking sent twice holds once. */
  get nextHoldKey(): string {
    return `${Deposit.referenceOf(this.#s.bookingId)}:hold:${this.#s.attempts + 1}`;
  }

  /**
   * The provider answered a hold: `held`, the deposit is held from `at` (DepositHeld); anything else, the card refused it, with the
   * provider's reason (DepositHoldFailed). Only a deposit asked, or whose hold failed and is asked again, takes an answer; any other
   * changes nothing.
   */
  settleHold(answer: HoldAnswer, at: Date): IResult<undefined> {
    if (this.#s.status !== 'requested' && this.#s.status !== 'hold-failed') return Result.ok();
    this.#s.attempts += 1;
    if (answer.status === 'held' && answer.id && answer.amount === this.#s.amount) {
      this.#s = { ...this.#s, status: 'held', holdId: answer.id, heldAt: at.toISOString(), failure: null };
      this.record(DepositHeldEvent.set({ ...this.#fact(), at: at.toISOString(), releaseOn: this.releaseOn }));
      return Result.ok();
    }
    const reason = answer.reason || answer.status || 'refused';
    this.#s = { ...this.#s, status: 'hold-failed', failure: reason };
    this.record(
      DepositHoldFailedEvent.set({ ...this.#fact(), reason, attempt: this.#s.attempts, at: at.toISOString() }),
    );
    return Result.ok();
  }

  /** Only the booking's traveller asks for a hold that failed to be asked again (RetryDepositHold); nothing is recorded here. */
  checkRetryBy(accountId: string): IResult<undefined> {
    if (accountId !== this.#s.travellerId) return Result.fail(new NotTheDepositTraveller());
    if (this.#s.status !== 'hold-failed') return Result.fail(new DepositHoldNotFailed(this.#s.status));
    return Result.ok();
  }

  /** The host side keeps the event without the deposit the provider could not hold, `by` the account that says so. */
  waiveDeposit(by: string, at: Date): IResult<undefined> {
    if (this.#s.status !== 'hold-failed') return Result.fail(new DepositHoldNotFailed(this.#s.status));
    this.#s = { ...this.#s, status: 'waived' };
    this.record(DepositWaivedEvent.set({ ...this.#fact(), by, at: at.toISOString() }));
    return Result.ok();
  }

  /**
   * Whether the sweep lets it go of on `today`: held, and either past its day without a damage declared, or claimed with its decision
   * still awaited when the provider's hold ends.
   */
  dueToRelease(today: string): boolean {
    if (this.#s.status !== 'held') return false;
    if (this.#s.claimId === null) return today >= this.releaseOn;
    const heldOn = (this.#s.heldAt ?? '').slice(0, 10);
    return today >= shift(heldOn, HOLD_LASTS_DAYS);
  }

  /**
   * The deposit is let go of at `at`: once its day came, when its booking was cancelled, or when the provider's hold ends undecided.
   * One asked but never held is let go of the same way, with nothing to let go of at the provider. One already let go of, taken or
   * waived changes nothing. Records DepositReleased.
   */
  letGoOfHold(at: Date): IResult<undefined> {
    if (!['requested', 'held', 'hold-failed'].includes(this.#s.status)) return Result.ok();
    this.#s = { ...this.#s, status: 'released' };
    this.record(DepositReleasedEvent.set({ ...this.#fact(), at: at.toISOString() }));
    return Result.ok();
  }

  /** Its host declared a damage against it, by the claim `claimId`: it waits for the decision. Only a held deposit is claimed, once. */
  markDamageClaimed(claimId: string): IResult<undefined> {
    if (this.#s.status !== 'held' || this.#s.claimId !== null) return Result.ok();
    this.#s = { ...this.#s, claimId };
    this.record(DepositClaimedEvent.set({ ...this.#fact(), claimId }));
    return Result.ok();
  }

  /**
   * An administrator decided the damage of the claim `claimId`: `amount` is taken from the deposit, never more than was held, and the rest
   * let go of (DepositCaptured); nothing taken lets all of it go (DepositReleased). A deposit no longer held, or for another claim, changes
   * nothing.
   */
  settleDamage(claimId: string, amount: number, at: Date): IResult<undefined> {
    if (this.#s.status !== 'held' || this.#s.claimId !== claimId) return Result.ok();
    const taken = Math.max(0, Math.min(Math.trunc(amount), this.#s.amount));
    if (taken === 0) return this.letGoOfHold(at);
    this.#s = { ...this.#s, status: 'captured', captured: taken };
    this.record(DepositCapturedEvent.set({ ...this.#fact(), claimId, captured: taken, at: at.toISOString() }));
    return Result.ok();
  }

  /** What was taken was paid to the host's account at `at`; nothing is recorded, the payout records it. */
  markPaidOut(at: Date): void {
    if (this.#s.status === 'captured' && this.#s.paidOutAt === null) this.#s.paidOutAt = at.toISOString();
  }

  get bookingId(): string {
    return this.#s.bookingId;
  }

  get listingId(): string {
    return this.#s.listingId;
  }

  get travellerId(): string {
    return this.#s.travellerId;
  }

  get hostId(): string {
    return this.#s.hostId;
  }

  get amount(): number {
    return this.#s.amount;
  }

  get currency(): string {
    return this.#s.currency;
  }

  get status(): DepositStatus {
    return this.#s.status;
  }

  get claimId(): string | null {
    return this.#s.claimId;
  }

  get holdId(): string | null {
    return this.#s.holdId;
  }

  get captured(): number | null {
    return this.#s.captured;
  }

  /** Whether what was taken is still owed to the host. */
  get owedToHost(): boolean {
    return this.#s.status === 'captured' && this.#s.paidOutAt === null;
  }

  toView(): DepositView {
    return viewOf(this.toSnapshot());
  }

  toSnapshot(): DepositSnapshot {
    return { id: this._id.value, version: this.version, ...this.#s };
  }

  #fact() {
    return {
      depositId: this._id.value,
      bookingId: this.#s.bookingId,
      travellerId: this.#s.travellerId,
      hostId: this.#s.hostId,
      amount: this.#s.amount,
      currency: this.#s.currency,
    };
  }
}

/** A deposit as its traveller and its host read it, from its snapshot. */
export function viewOf(s: DepositSnapshot): DepositView {
  return {
    bookingId: s.bookingId,
    amount: s.amount,
    currency: s.currency,
    status: s.status,
    holdOn: shift(s.startsOn, -1),
    releaseOn: shift(s.endsOn, RELEASE_AFTER_DAYS),
    failure: s.failure,
    claimed: s.claimId !== null,
    claimId: s.claimId,
    captured: s.captured,
  };
}

/** The day `days` after `day`, YYYY-MM-DD. */
function shift(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
