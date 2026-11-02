import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  PayoutAccountDisabledEvent,
  PayoutAccountEnabledEvent,
  PayoutAccountOpenedEvent,
} from '@Contexts/Payments/Domain/PayoutAccount/Events/PayoutAccountEvents';

/** Where an account stands: pending until the provider says it is enabled, or disabled. Only the provider changes it. */
export const PayoutAccountStatus = {
  PENDING: 'pending',
  ENABLED: 'enabled',
  DISABLED: 'disabled',
} as const;
export type PayoutAccountStatus = (typeof PayoutAccountStatus)[keyof typeof PayoutAccountStatus];

/** A payout account as it is stored: plain values. `statusAt` is the provider's time of the last status it told. */
export interface PayoutAccountSnapshot {
  id: string;
  hostId: string;
  providerAccountId: string;
  onboardingUrl: string;
  status: PayoutAccountStatus;
  statusAt: number | null;
  version: number;
}

/**
 * A host's account with the payment provider, to be paid through. There is one per host. The provider opened it and
 * knows its onboarding; OpenStay keeps what the provider said, and believes the provider's word on its status, and
 * nobody else's.
 */
export class PayoutAccount extends AggregateRoot {
  readonly #hostId: string;
  readonly #providerAccountId: string;
  readonly #onboardingUrl: string;
  #status: PayoutAccountStatus;
  #statusAt: number | null;

  private constructor(fields: {
    id: Id;
    version: number;
    hostId: string;
    providerAccountId: string;
    onboardingUrl: string;
    status: PayoutAccountStatus;
    statusAt: number | null;
  }) {
    super(fields.id, fields.version);
    this.#hostId = fields.hostId;
    this.#providerAccountId = fields.providerAccountId;
    this.#onboardingUrl = fields.onboardingUrl;
    this.#status = fields.status;
    this.#statusAt = fields.statusAt;
  }

  /** Keeps the account the provider opened for a host: pending, with the onboarding url as the provider gave it. */
  static open({
    hostId,
    providerAccountId,
    onboardingUrl,
  }: {
    hostId: string;
    providerAccountId: string;
    onboardingUrl: string;
  }): PayoutAccount {
    const account = new PayoutAccount({
      id: Id.generate(),
      version: 0,
      hostId,
      providerAccountId,
      onboardingUrl,
      status: PayoutAccountStatus.PENDING,
      statusAt: null,
    });
    account.record(PayoutAccountOpenedEvent.set(account.facts()));
    return account;
  }

  /** Rebuilds an account from storage. Records nothing. */
  static fromSnapshot(snapshot: PayoutAccountSnapshot): PayoutAccount {
    return new PayoutAccount({
      id: new Id(snapshot.id),
      version: snapshot.version,
      hostId: snapshot.hostId,
      providerAccountId: snapshot.providerAccountId,
      onboardingUrl: snapshot.onboardingUrl,
      status: snapshot.status,
      statusAt: snapshot.statusAt,
    });
  }

  toSnapshot(): PayoutAccountSnapshot {
    return {
      id: this.id.value,
      hostId: this.#hostId,
      providerAccountId: this.#providerAccountId,
      onboardingUrl: this.#onboardingUrl,
      status: this.#status,
      statusAt: this.#statusAt,
      version: this.version,
    };
  }

  /**
   * The provider says what the account's status is, at `at` (its own time, when it gave one). A word older than the last
   * one heard is ignored, and so is a status that is not enabled or disabled, or that the account already has: none of
   * them is a refusal, since the provider tells again what it already told.
   */
  providerSays(status: string, at: number | null): IResult {
    if (status !== PayoutAccountStatus.ENABLED && status !== PayoutAccountStatus.DISABLED) return Result.ok();
    if (at !== null && this.#statusAt !== null && at < this.#statusAt) return Result.ok();
    if (at !== null) this.#statusAt = at;
    if (status === this.#status) return Result.ok();

    this.#status = status;
    if (status === PayoutAccountStatus.ENABLED) this.record(PayoutAccountEnabledEvent.set(this.facts()));
    else this.record(PayoutAccountDisabledEvent.set(this.facts()));
    return Result.ok();
  }

  get id(): Id {
    return this._id;
  }

  get hostId(): string {
    return this.#hostId;
  }

  /** The provider's id for the account, as the payouts name it. */
  get providerAccountId(): string {
    return this.#providerAccountId;
  }

  /** Whether the provider says the account is enabled: only then is its host paid. */
  isEnabled(): boolean {
    return this.#status === PayoutAccountStatus.ENABLED;
  }

  private facts() {
    return {
      payoutAccountId: this.id.value,
      hostId: this.#hostId,
      providerAccountId: this.#providerAccountId,
    };
  }
}
