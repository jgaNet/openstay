import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  isPayoutAccountStatus,
  isPayoutSchedule,
  isWeekday,
  PayoutAccountSnapshot,
  PayoutAccountStatus,
  PayoutSchedule,
  Weekday,
} from './DTOs';
import {
  InvalidOnboardingUrl,
  InvalidPayoutSchedule,
  InvalidProviderAccount,
  InvalidWeekday,
  ProviderAccountNotPending,
} from './PayoutAccountExceptions';
import {
  PayoutAccountDisabledEvent,
  PayoutAccountEnabledEvent,
  PayoutAccountOpenedEvent,
  PayoutScheduleSetEvent,
} from './PayoutAccountEvents';

/**
 * A host's account with the payment provider, through which the host is paid (docs/adr/0031). One per host. It is opened
 * `pending` from the provider's answer, and only the provider's word moves it to `enabled` or `disabled`.
 */
export class PayoutAccount extends AggregateRoot {
  readonly #hostId: string;
  readonly #providerAccountId: string;
  readonly #onboardingUrl: string;
  #status: PayoutAccountStatus;
  #schedule: PayoutSchedule;
  #weekday: Weekday | null;

  private constructor(id: Id, fields: Omit<PayoutAccountSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#hostId = fields.hostId;
    this.#providerAccountId = fields.providerAccountId;
    this.#onboardingUrl = fields.onboardingUrl;
    this.#status = fields.status;
    this.#schedule = fields.schedule;
    this.#weekday = fields.weekday;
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
        schedule: 'daily',
        weekday: null,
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
    if (!isPayoutSchedule(snapshot.schedule) || (snapshot.schedule === 'weekly') !== isWeekday(snapshot.weekday)) {
      throw new Error(
        `A stored payout account has the schedule ${String(snapshot.schedule)} on ${String(snapshot.weekday)}`,
      );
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

  get schedule(): PayoutSchedule {
    return this.#schedule;
  }

  get weekday(): Weekday | null {
    return this.#weekday;
  }

  /**
   * The host chooses how they are paid (ADR 49): `daily`, paid per booking, or `weekly` on a weekday, which a weekly schedule must name.
   * A daily schedule keeps no weekday, whatever was sent with it. The same schedule twice is nothing new. Records `PayoutScheduleSet`.
   * A change of schedule moves no money: what is owed is paid on the next run that the new schedule allows.
   */
  setSchedule(schedule: unknown, weekday: unknown): IResult<undefined> {
    if (!isPayoutSchedule(schedule)) return Result.fail(new InvalidPayoutSchedule(schedule));

    let next: Weekday | null = null;
    if (schedule === 'weekly') {
      if (!isWeekday(weekday)) return Result.fail(new InvalidWeekday(weekday));
      next = weekday;
    }
    if (schedule === this.#schedule && next === this.#weekday) return Result.ok();

    this.#schedule = schedule;
    this.#weekday = next;
    this.record(
      PayoutScheduleSetEvent.set({
        payoutAccountId: this._id.value,
        hostId: this.#hostId,
        schedule,
        weekday: next,
      }),
    );
    return Result.ok();
  }

  toSnapshot(): PayoutAccountSnapshot {
    return {
      id: this._id.value,
      hostId: this.#hostId,
      providerAccountId: this.#providerAccountId,
      status: this.#status,
      onboardingUrl: this.#onboardingUrl,
      schedule: this.#schedule,
      weekday: this.#weekday,
      version: this.version,
    };
  }
}
