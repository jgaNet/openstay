import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { CardCheckEndedEvent, CardCheckStartedEvent, CardVerifiedEvent } from './CardCheckEvents';
import { InvalidProviderCardCheck } from './CardCheckExceptions';
import { CardCheckStatus, CardCheckView } from './CardCheckReadModels';

/** A traveller's card check as it is stored. */
export interface CardCheckSnapshot {
  id: string;
  accountId: string;
  status: CardCheckStatus;
  /** How many times a check was started at the provider: each attempt is asked once, under a key of its own. */
  attempt: number;
  /** The provider's id of what it opened for the current attempt (Stripe's Checkout Session in setup mode). */
  providerId: string;
  checkUrl: string | null;
  verifiedAt: string | null;
  version: number;
}

/**
 * A traveller's card, verified at the provider and never charged (the free-hosting storm): a free stay is asked for by a traveller
 * whose card is verified, which keeps out the accounts made to waste a host's nights. One check per account: it is started on the
 * provider's page, verified once the provider says so, and stays verified; a page that expired unverified ends the attempt, and a new
 * one may be started. No money is ever taken or held here.
 */
export class CardCheck extends AggregateRoot {
  readonly #accountId: string;
  #status: CardCheckStatus;
  #attempt: number;
  #providerId: string;
  #checkUrl: string | null;
  #verifiedAt: string | null;

  private constructor(id: Id, fields: Omit<CardCheckSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#accountId = fields.accountId;
    this.#status = fields.status;
    this.#attempt = fields.attempt;
    this.#providerId = fields.providerId;
    this.#checkUrl = fields.checkUrl;
    this.#verifiedAt = fields.verifiedAt;
  }

  /** The reference the provider keeps on the check, by which its webhooks name it. */
  static referenceOf(accountId: string): string {
    return `card-check:${accountId}`;
  }

  /** The key the provider request of an attempt carries: one per account and attempt, so each attempt is asked once. */
  static idempotencyKeyOf(accountId: string, attempt: number): string {
    return `card-check:${accountId}:${attempt}`;
  }

  /** The attempt a new check of `existing` would be: the first, or the one after an attempt that ended. */
  static nextAttempt(existing: CardCheck | null): number {
    return existing ? existing.#attempt + 1 : 1;
  }

  /** A traveller's first card check, on the page the provider opened for it. Records that it started. */
  static startCheck({
    accountId,
    provider,
  }: {
    accountId: string;
    provider: { id: string; checkUrl: string };
  }): IResult<CardCheck> {
    const valid = validProvider(provider);
    if (valid.isFailure()) return Result.fail(valid.error);
    const check = new CardCheck(
      Id.generate(),
      {
        accountId,
        status: 'started',
        attempt: 1,
        providerId: provider.id,
        checkUrl: provider.checkUrl,
        verifiedAt: null,
      },
      0,
    );
    check.record(CardCheckStartedEvent.set({ cardCheckId: check._id.value, accountId, providerId: provider.id }));
    return Result.ok(check);
  }

  /** Rebuilds a check from storage. It records nothing: a stored check is not a new fact. */
  static fromSnapshot(snapshot: CardCheckSnapshot): CardCheck {
    const { id, version, ...fields } = snapshot;
    if (
      !Number.isInteger(fields.attempt) ||
      fields.attempt < 1 ||
      !['started', 'verified', 'ended'].includes(fields.status)
    ) {
      throw new Error(`Corrupted card check ${id}`);
    }
    return new CardCheck(new Id(id), fields, version);
  }

  /**
   * Starts a new attempt, on the page the provider opened for it, once the last one ended. One under way or verified changes
   * nothing: the traveller is sent to the same page, or needs none — unless `another`: a verified card the provider could not hold a
   * deposit on is replaced by another one, on a new attempt (the event-venues storm).
   */
  restartCheck(provider: { id: string; checkUrl: string }, another = false): IResult<undefined> {
    const valid = validProvider(provider);
    if (valid.isFailure()) return valid;
    if (this.#status !== 'ended' && !(another && this.#status === 'verified')) return Result.ok();
    this.#status = 'started';
    this.#attempt += 1;
    this.#providerId = provider.id;
    this.#checkUrl = provider.checkUrl;
    this.record(
      CardCheckStartedEvent.set({ cardCheckId: this._id.value, accountId: this.#accountId, providerId: provider.id }),
    );
    return Result.ok();
  }

  /** The provider says the card is verified, at `at`: the check is verified for good. Said again, it changes nothing. */
  confirmVerified(at: Date): void {
    if (this.#status === 'verified') return;
    this.#status = 'verified';
    this.#checkUrl = null;
    this.#verifiedAt = at.toISOString();
    this.record(
      CardVerifiedEvent.set({ cardCheckId: this._id.value, accountId: this.#accountId, verifiedAt: this.#verifiedAt }),
    );
  }

  /**
   * The provider says the attempt `providerId` ended unverified: a check under way on that page ends. One verified, or already moved on
   * to another page, changes nothing.
   */
  endAttempt(providerId: string, reason: string): void {
    if (this.#status !== 'started' || providerId !== this.#providerId) return;
    this.#status = 'ended';
    this.#checkUrl = null;
    this.record(CardCheckEndedEvent.set({ cardCheckId: this._id.value, accountId: this.#accountId, reason }));
  }

  get accountId(): string {
    return this.#accountId;
  }

  get status(): CardCheckStatus {
    return this.#status;
  }

  get attempt(): number {
    return this.#attempt;
  }

  toView(): CardCheckView {
    return { status: this.#status, checkUrl: this.#checkUrl, verifiedAt: this.#verifiedAt };
  }

  toSnapshot(): CardCheckSnapshot {
    return {
      id: this._id.value,
      accountId: this.#accountId,
      status: this.#status,
      attempt: this.#attempt,
      providerId: this.#providerId,
      checkUrl: this.#checkUrl,
      verifiedAt: this.#verifiedAt,
      version: this.version,
    };
  }
}

function validProvider(provider: { id: string; checkUrl: string }): IResult<undefined> {
  if (
    typeof provider.id !== 'string' ||
    provider.id === '' ||
    typeof provider.checkUrl !== 'string' ||
    provider.checkUrl === ''
  ) {
    return Result.fail(new InvalidProviderCardCheck('no id or no page'));
  }
  return Result.ok();
}
