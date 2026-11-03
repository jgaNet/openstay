import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  PayoutAccountDisabledEvent,
  PayoutAccountEnabledEvent,
  PayoutAccountOpenedEvent,
  PayoutScheduleSetEvent,
} from '@Contexts/Payments/Domain/PayoutAccount/Events/PayoutAccountEvents';
import {
  InvalidProviderAccount,
  UnknownAccountStatus,
  UnknownPayoutSchedule,
  UnknownWeekday,
  WeekdayRequired,
} from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import {
  isPayoutAccountStatus,
  PayoutAccountStatus,
} from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountStatus';
import {
  isPayoutSchedule,
  isWeekday,
  PayoutSchedule,
  Weekday,
} from '@Contexts/Payments/Domain/PayoutAccount/PayoutSchedule';

/** What the database holds of a payout account, as it was last written. */
export interface PayoutAccountSnapshot {
  id: string;
  hostId: string;
  providerAccountId: string;
  onboardingUrl: string;
  status: PayoutAccountStatus;
  /** When the provider last spoke of the status, in unix seconds: an older word does not undo a newer one. */
  statusAt: number;
  schedule: PayoutSchedule;
  /** The weekday a weekly schedule pays on, in UTC; null for a daily schedule. */
  weekday: Weekday | null;
  version: number;
}

/**
 * A host's account at the payment provider, one per host. The provider opened it and the provider alone says what it
 * is: pending until it says enabled or disabled. The onboarding url is the provider's, kept as it was given. The account
 * also holds when the host is paid: per booking (the default), or once a week on a weekday (feature 47).
 */
export class PayoutAccount extends AggregateRoot {
  readonly hostId: string;
  readonly providerAccountId: string;
  readonly onboardingUrl: string;
  #status: PayoutAccountStatus;
  #statusAt: number;
  #schedule: PayoutSchedule;
  #weekday: Weekday | null;

  private constructor(
    id: Id,
    hostId: string,
    providerAccountId: string,
    onboardingUrl: string,
    status: PayoutAccountStatus,
    statusAt: number,
    schedule: PayoutSchedule,
    weekday: Weekday | null,
    version: number,
  ) {
    super(id, version);
    this.hostId = hostId;
    this.providerAccountId = providerAccountId;
    this.onboardingUrl = onboardingUrl;
    this.#status = status;
    this.#statusAt = statusAt;
    this.#schedule = schedule;
    this.#weekday = weekday;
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
      PayoutSchedule.DAILY,
      null,
      0,
    );
    account.record(PayoutAccountOpenedEvent.set({ hostId, providerAccountId }));
    return Result.ok(account);
  }

  /** Rebuilds the account from storage: records nothing, and throws on corrupted data. */
  static fromSnapshot(snapshot: PayoutAccountSnapshot): PayoutAccount {
    if (!isPayoutAccountStatus(snapshot.status)) throw new Error(`Corrupted payout account ${snapshot.id}`);
    if (!isPayoutSchedule(snapshot.schedule)) throw new Error(`Corrupted payout schedule ${snapshot.id}`);
    return new PayoutAccount(
      new Id(snapshot.id),
      snapshot.hostId,
      snapshot.providerAccountId,
      snapshot.onboardingUrl,
      snapshot.status,
      snapshot.statusAt,
      snapshot.schedule,
      snapshot.weekday,
      snapshot.version,
    );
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

  /**
   * The host chooses when they are paid: `daily`, per booking as each stay begins (the default), or `weekly`, once a week on the
   * weekday named (UTC). A daily schedule keeps no weekday. The same choice again changes nothing. Records PayoutScheduleSet when it does.
   */
  setSchedule({ schedule, weekday }: { schedule: string; weekday?: string | null }): IResult<unknown> {
    if (!isPayoutSchedule(schedule)) return Result.fail(new UnknownPayoutSchedule());

    let next: Weekday | null = null;
    if (schedule === PayoutSchedule.WEEKLY) {
      if (weekday === undefined || weekday === null) return Result.fail(new WeekdayRequired());
      if (!isWeekday(weekday)) return Result.fail(new UnknownWeekday());
      next = weekday;
    }

    if (schedule === this.#schedule && next === this.#weekday) return Result.ok();

    this.#schedule = schedule;
    this.#weekday = next;
    this.record(PayoutScheduleSetEvent.set({ hostId: this.hostId, schedule, weekday: next }));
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
      schedule: this.#schedule,
      weekday: this.#weekday,
      version: this.version,
    };
  }
}
