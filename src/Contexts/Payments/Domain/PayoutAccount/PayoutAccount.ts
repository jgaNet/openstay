import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  PayoutAccountDisabledEvent,
  PayoutAccountEnabledEvent,
  PayoutAccountOpenedEvent,
} from '@Contexts/Payments/Domain/PayoutAccount/Events/PayoutAccountEvents';
import {
  InvalidProviderAccount,
  UnknownAccountStatus,
} from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import {
  isPayoutAccountStatus,
  PayoutAccountStatus,
} from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountStatus';

/** What the database holds of a payout account, as it was last written. */
export interface PayoutAccountSnapshot {
  id: string;
  hostId: string;
  providerAccountId: string;
  onboardingUrl: string;
  status: PayoutAccountStatus;
  /** When the provider last spoke of the status, in unix seconds: an older word does not undo a newer one. */
  statusAt: number;
  version: number;
}

/**
 * A host's account at the payment provider, one per host. The provider opened it and the provider alone says what it
 * is: pending until it says enabled or disabled. The onboarding url is the provider's, kept as it was given.
 */
export class PayoutAccount extends AggregateRoot {
  readonly hostId: string;
  readonly providerAccountId: string;
  readonly onboardingUrl: string;
  #status: PayoutAccountStatus;
  #statusAt: number;

  private constructor(
    id: Id,
    hostId: string,
    providerAccountId: string,
    onboardingUrl: string,
    status: PayoutAccountStatus,
    statusAt: number,
    version: number,
  ) {
    super(id, version);
    this.hostId = hostId;
    this.providerAccountId = providerAccountId;
    this.onboardingUrl = onboardingUrl;
    this.#status = status;
    this.#statusAt = statusAt;
  }

  /** Keeps the account the provider opened for a host. The provider proposes, the account refuses what is not one. */
  static open({
    hostId,
    providerAccountId,
    onboardingUrl,
    status,
    at = 0,
  }: {
    hostId: string;
    providerAccountId: string;
    onboardingUrl: string;
    status: string;
    at?: number;
  }): IResult<PayoutAccount> {
    const valid =
      typeof providerAccountId === 'string' &&
      providerAccountId.trim() !== '' &&
      typeof onboardingUrl === 'string' &&
      onboardingUrl.trim() !== '' &&
      isPayoutAccountStatus(status);
    if (!valid) return Result.fail(new InvalidProviderAccount());

    const account = new PayoutAccount(
      Id.generate(),
      hostId,
      providerAccountId,
      onboardingUrl,
      status as PayoutAccountStatus,
      at,
      0,
    );
    account.record(PayoutAccountOpenedEvent.set({ hostId, providerAccountId }));
    return Result.ok(account);
  }

  /** Rebuilds the account from storage: records nothing, and throws on corrupted data. */
  static fromSnapshot(snapshot: PayoutAccountSnapshot): PayoutAccount {
    if (!isPayoutAccountStatus(snapshot.status)) throw new Error(`Corrupted payout account ${snapshot.id}`);
    return new PayoutAccount(
      new Id(snapshot.id),
      snapshot.hostId,
      snapshot.providerAccountId,
      snapshot.onboardingUrl,
      snapshot.status,
      snapshot.statusAt,
      snapshot.version,
    );
  }

  get status(): PayoutAccountStatus {
    return this.#status;
  }

  /**
   * The provider says what the account is now, at the moment it says it. A word older than the last one heard is
   * ignored, and so is one that changes nothing; enabled and disabled are told as facts.
   */
  applyProviderStatus({ status, at }: { status: string; at: number }): IResult<unknown> {
    if (!isPayoutAccountStatus(status)) return Result.fail(new UnknownAccountStatus());
    if (at < this.#statusAt) return Result.ok();

    this.#statusAt = at;
    if (status === this.#status) return Result.ok();

    this.#status = status;
    const fact = { hostId: this.hostId, providerAccountId: this.providerAccountId };
    if (status === PayoutAccountStatus.ENABLED) this.record(PayoutAccountEnabledEvent.set(fact));
    if (status === PayoutAccountStatus.DISABLED) this.record(PayoutAccountDisabledEvent.set(fact));
    return Result.ok();
  }

  toSnapshot(): PayoutAccountSnapshot {
    return {
      id: this._id.value,
      hostId: this.hostId,
      providerAccountId: this.providerAccountId,
      onboardingUrl: this.onboardingUrl,
      status: this.#status,
      statusAt: this.#statusAt,
      version: this.version,
    };
  }
}
