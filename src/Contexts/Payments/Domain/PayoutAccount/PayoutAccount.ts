import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  PayoutAccountDisabledEvent,
  PayoutAccountEnabledEvent,
  PayoutAccountOpenedEvent,
  PayoutScheduleSetEvent,
} from '@Contexts/Payments/Domain/PayoutAccount/Events/PayoutAccountEvents';
import {
  InvalidPayoutSchedule,
  InvalidPayoutWeekday,
} from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

/** Where an account stands: pending until the provider says it is enabled, or disabled. Only the provider changes it. */
export const PayoutAccountStatus = {
  PENDING: 'pending',
  ENABLED: 'enabled',
  DISABLED: 'disabled',
} as const;
export type PayoutAccountStatus = (typeof PayoutAccountStatus)[keyof typeof PayoutAccountStatus];

/** How a host is paid: per booking (`daily`, the default), or all that is due at once on a weekday (`weekly`). */
export const PayoutSchedule = { DAILY: 'daily', WEEKLY: 'weekly' } as const;
export type PayoutSchedule = (typeof PayoutSchedule)[keyof typeof PayoutSchedule];

/** The weekdays a weekly schedule may name, in the order of `Date.getUTCDay()` (Sunday is 0). */
export const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** A payout account as it is stored: plain values. `statusAt` is the provider's time of the last status it told. */
export interface PayoutAccountSnapshot {
  id: string;
  hostId: string;
  providerAccountId: string;
  onboardingUrl: string;
  status: PayoutAccountStatus;
  statusAt: number | null;
  schedule: PayoutSchedule;
  weekday: Weekday | null;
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
  #schedule: PayoutSchedule;
  #weekday: Weekday | null;

  private constructor(fields: {
    id: Id;
    version: number;
    hostId: string;
    providerAccountId: string;
    onboardingUrl: string;
    status: PayoutAccountStatus;
    statusAt: number | null;
    schedule: PayoutSchedule;
    weekday: Weekday | null;
  }) {
    super(fields.id, fields.version);
    this.#hostId = fields.hostId;
    this.#providerAccountId = fields.providerAccountId;
    this.#onboardingUrl = fields.onboardingUrl;
    this.#status = fields.status;
    this.#statusAt = fields.statusAt;
    this.#schedule = fields.schedule;
    this.#weekday = fields.weekday;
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
      schedule: PayoutSchedule.DAILY,
      weekday: null,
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
      schedule: snapshot.schedule,
      weekday: snapshot.weekday,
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
      schedule: this.#schedule,
      weekday: this.#weekday,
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

  /**
   * The host chooses how they are paid: `daily` (per booking) or `weekly`, on a weekday. A weekly schedule names its weekday; a
   * daily one has none, and one named is ignored. Anything else is refused, with the rule's exception.
   */
  setSchedule({ schedule, weekday }: { schedule: string; weekday?: string | null }): IResult {
    if (schedule === PayoutSchedule.DAILY) {
      this.#schedule = PayoutSchedule.DAILY;
      this.#weekday = null;
    } else if (schedule === PayoutSchedule.WEEKLY) {
      const day = WEEKDAYS.find(name => name === weekday);
      if (!day) return Result.fail(new InvalidPayoutWeekday(weekday ?? null));
      this.#schedule = PayoutSchedule.WEEKLY;
      this.#weekday = day;
    } else {
      return Result.fail(new InvalidPayoutSchedule(schedule));
    }
    this.record(PayoutScheduleSetEvent.set({ ...this.facts(), schedule: this.#schedule, weekday: this.#weekday }));
    return Result.ok();
  }

  /** Whether the host is paid all that is due at once, on their weekday, and not per booking. */
  isWeekly(): boolean {
    return this.#schedule === PayoutSchedule.WEEKLY;
  }

  /** Whether the host may be paid at `at`: always on a daily schedule, only on the schedule's weekday (in UTC) on a weekly one. */
  paysAt(at: Date): boolean {
    return !this.isWeekly() || WEEKDAYS[at.getUTCDay()] === this.#weekday;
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
