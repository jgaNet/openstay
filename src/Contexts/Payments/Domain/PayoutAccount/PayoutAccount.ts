import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { isPayoutAccountStatus, PayoutAccountSnapshot, PayoutAccountStatus } from './DTOs';
import { InvalidOnboardingUrl, InvalidProviderAccount, ProviderAccountNotPending } from './PayoutAccountExceptions';
import { PayoutAccountDisabledEvent, PayoutAccountEnabledEvent, PayoutAccountOpenedEvent } from './PayoutAccountEvents';

/**
 * A host's account with the payment provider, through which the host is paid (docs/adr/0031). One per host. It is opened
 * `pending` from the provider's answer, and only the provider's word moves it to `enabled` or `disabled`.
 */
export class PayoutAccount extends AggregateRoot {
  readonly #hostId: string;
  readonly #providerAccountId: string;
  readonly #onboardingUrl: string;
  #status: PayoutAccountStatus;

  private constructor(id: Id, fields: Omit<PayoutAccountSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#hostId = fields.hostId;
    this.#providerAccountId = fields.providerAccountId;
    this.#onboardingUrl = fields.onboardingUrl;
    this.#status = fields.status;
  }

  /**
   * Opens the host's account from the provider's answer. The answer is checked here, so a provider's answer that is not
   * an account pending with an onboarding link is refused, whatever sent it.
   */
  static create(opened: {
    hostId: string;
    providerAccountId: unknown;
    status: unknown;
    onboardingUrl: unknown;
  }): IResult<PayoutAccount> {
    if (typeof opened.providerAccountId !== 'string' || opened.providerAccountId.trim() === '') {
      return Result.fail(new InvalidProviderAccount(opened.providerAccountId));
    }
    if (opened.status !== 'pending') return Result.fail(new ProviderAccountNotPending(opened.status));
    if (typeof opened.onboardingUrl !== 'string' || opened.onboardingUrl.trim() === '') {
      return Result.fail(new InvalidOnboardingUrl(opened.onboardingUrl));
    }

    const account = new PayoutAccount(
      Id.generate(),
      {
        hostId: opened.hostId,
        providerAccountId: opened.providerAccountId,
        status: 'pending',
        onboardingUrl: opened.onboardingUrl,
      },
      0,
    );
    account.record(
      PayoutAccountOpenedEvent.set({
        payoutAccountId: account._id.value,
        hostId: opened.hostId,
        providerAccountId: opened.providerAccountId,
      }),
    );
    return Result.ok(account);
  }

  /** Rebuilds an account from storage. It records nothing: a stored account is not a new fact. */
  static fromSnapshot(snapshot: PayoutAccountSnapshot): PayoutAccount {
    if (!isPayoutAccountStatus(snapshot.status)) {
      throw new Error(`A stored payout account has the status ${String(snapshot.status)}`);
    }
    const { id, version, ...fields } = snapshot;
    return new PayoutAccount(new Id(id), fields, version);
  }

  /**
   * The provider says the account is enabled or disabled. The same word twice is nothing new, and `pending` moves nothing:
   * an account goes back to pending only by the provider opening it, which it does once.
   */
  receiveProviderStatus(status: PayoutAccountStatus): void {
    if (status === 'pending' || status === this.#status) return;

    this.#status = status;
    const payload = { payoutAccountId: this._id.value, hostId: this.#hostId };
    if (status === 'enabled') this.record(PayoutAccountEnabledEvent.set(payload));
    else this.record(PayoutAccountDisabledEvent.set(payload));
  }

  get hostId(): string {
    return this.#hostId;
  }

  get providerAccountId(): string {
    return this.#providerAccountId;
  }

  get onboardingUrl(): string {
    return this.#onboardingUrl;
  }

  get status(): PayoutAccountStatus {
    return this.#status;
  }

  toSnapshot(): PayoutAccountSnapshot {
    return {
      id: this._id.value,
      hostId: this.#hostId,
      providerAccountId: this.#providerAccountId,
      status: this.#status,
      onboardingUrl: this.#onboardingUrl,
      version: this.version,
    };
  }
}
