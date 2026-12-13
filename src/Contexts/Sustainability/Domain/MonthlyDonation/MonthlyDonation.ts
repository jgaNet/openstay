import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  InvalidDonationAmount,
  InvalidDonationName,
} from '@Contexts/Sustainability/Domain/Donation/DonationExceptions';

import { MONTHLY_DONATION_STATUSES, MonthlyDonationSnapshot, MonthlyDonationStatus } from './DTOs';
import {
  MonthlyDonationAbandonedEvent,
  MonthlyDonationActivatedEvent,
  MonthlyDonationAmountChangedEvent,
  MonthlyDonationLapsedEvent,
  MonthlyDonationPledgedEvent,
  MonthlyDonationStoppedEvent,
} from './MonthlyDonationEvents';
import { MonthlyDonationEnded, MonthlyDonationNotActive, MonthlyDonationNotYours } from './MonthlyDonationExceptions';

/**
 * A monthly donation (ADR 139): an account's pledge to give Port Ouvert an amount every month through the provider. It is never a booking's
 * money and never a commission. Its id is born here, when it is pledged; it is `pending` until the provider takes a first month, then
 * `active`. Its donor stops it, or changes its amount from the next month on; the provider may give up a month it cannot take, and it
 * lapses, or, if it never ran, is abandoned. `stopped`, `lapsed` and `abandoned` are ended, and final. Each month the provider takes is a donation of its own, which the pledge counts
 * once by the provider's charge id.
 */
export class MonthlyDonation extends AggregateRoot {
  readonly #accountId: string;
  readonly #public: boolean;
  readonly #name: string | null;
  readonly #createdAt: string;
  #amount: number;
  #status: MonthlyDonationStatus;
  #charges: string[];
  #endedAt: string | null;

  private constructor(id: Id, version: number, s: Omit<MonthlyDonationSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#accountId = s.accountId;
    this.#amount = s.amount;
    this.#public = s.public;
    this.#name = s.name;
    this.#status = s.status;
    this.#charges = [...s.charges];
    this.#createdAt = s.createdAt;
    this.#endedAt = s.endedAt;
  }

  /**
   * Pledges a monthly donation: an amount in cents, at least 100, and, when it is public, a name of 1 to 100 characters, as a donation's.
   * One that is not public keeps no name.
   */
  static pledgeMonthly(input: {
    accountId: string;
    amount: number;
    public: boolean;
    name: string | null;
    at: Date;
  }): IResult<MonthlyDonation> {
    const amount = validAmount(input.amount);
    if (amount.isFailure()) return Result.fail(amount.error);
    let name: string | null = null;
    if (input.public) {
      const given = input.name ?? '';
      if (given.length < 1 || given.length > 100 || given.trim().length === 0) {
        return Result.fail(new InvalidDonationName(given.length));
      }
      name = given;
    }

    const at = input.at.toISOString();
    const monthly = new MonthlyDonation(Id.generate(), 0, {
      accountId: input.accountId,
      amount: input.amount,
      public: input.public,
      name,
      status: 'pending',
      charges: [],
      createdAt: at,
      endedAt: null,
    });
    monthly.record(
      MonthlyDonationPledgedEvent.set({
        monthlyDonationId: monthly._id.value,
        accountId: input.accountId,
        amount: input.amount,
        at,
      }),
    );
    return Result.ok(monthly);
  }

  /** Its donor stops it: no month is taken after it. Only the donor may, and an ended pledge is not stopped again. */
  stop(input: { by: string; at: Date }): IResult<string> {
    const id = this._id.value;
    if (input.by !== this.#accountId) return Result.fail(new MonthlyDonationNotYours(id));
    if (this.#isEnded()) return Result.fail(new MonthlyDonationEnded(id, this.#status));

    const at = input.at.toISOString();
    this.#status = 'stopped';
    this.#endedAt = at;
    this.record(MonthlyDonationStoppedEvent.set({ monthlyDonationId: id, accountId: this.#accountId, at }));
    return Result.ok(id);
  }

  /**
   * Its donor changes the amount, taken from the next month on: only the donor, of a pledge that runs; one whose first month is not paid
   * has no next month yet. The same amount again changes nothing and records nothing.
   */
  changeAmount(input: { by: string; amount: number; at: Date }): IResult<string> {
    const id = this._id.value;
    if (input.by !== this.#accountId) return Result.fail(new MonthlyDonationNotYours(id));
    if (this.#isEnded()) return Result.fail(new MonthlyDonationEnded(id, this.#status));
    const amount = validAmount(input.amount);
    if (amount.isFailure()) return Result.fail(amount.error);
    if (this.#status !== 'active') return Result.fail(new MonthlyDonationNotActive(id));
    if (input.amount === this.#amount) return Result.ok(id);

    this.#amount = input.amount;
    this.record(
      MonthlyDonationAmountChangedEvent.set({
        monthlyDonationId: id,
        accountId: this.#accountId,
        amount: input.amount,
        at: input.at.toISOString(),
      }),
    );
    return Result.ok(id);
  }

  /**
   * The provider took a month, under its charge id: true when it is new, and the month is then a donation of its own; false when the
   * charge was already received, and nothing changes. The first month makes a pending pledge active. A month taken after a stop or a
   * lapse is still money given: it counts, and the pledge stays ended.
   */
  receiveMonth(input: { chargeId: string; at: Date }): boolean {
    if (this.#charges.includes(input.chargeId)) return false;
    this.#charges.push(input.chargeId);
    if (this.#status === 'pending') {
      this.#status = 'active';
      this.record(
        MonthlyDonationActivatedEvent.set({
          monthlyDonationId: this._id.value,
          accountId: this.#accountId,
          at: input.at.toISOString(),
        }),
      );
    }
    return true;
  }

  /**
   * The provider gave up: a pledge that ran lapses, and its donor is told; one whose first month was never paid (its page expired) is
   * abandoned, and nobody is told. One that is already ended changes nothing and records nothing.
   */
  lapse(input: { at: Date }): void {
    if (this.#isEnded()) return;
    const at = input.at.toISOString();
    if (this.#status === 'pending') {
      this.#status = 'abandoned';
      this.#endedAt = at;
      this.record(
        MonthlyDonationAbandonedEvent.set({ monthlyDonationId: this._id.value, accountId: this.#accountId, at }),
      );
      return;
    }
    this.#status = 'lapsed';
    this.#endedAt = at;
    this.record(
      MonthlyDonationLapsedEvent.set({
        monthlyDonationId: this._id.value,
        accountId: this.#accountId,
        amount: this.#amount,
        at,
      }),
    );
  }

  /** Rebuilds a monthly donation from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: MonthlyDonationSnapshot): MonthlyDonation {
    const { id, version, ...rest } = snapshot;
    if (
      !MONTHLY_DONATION_STATUSES.includes(rest.status) ||
      !Number.isInteger(rest.amount) ||
      !Array.isArray(rest.charges)
    ) {
      throw new Error(`Corrupted monthly donation ${id}`);
    }
    return new MonthlyDonation(new Id(id), version, rest);
  }

  #isEnded(): boolean {
    return this.#status === 'stopped' || this.#status === 'lapsed' || this.#status === 'abandoned';
  }

  get accountId(): string {
    return this.#accountId;
  }

  /** Whether each month it gives may be shown by name, and the name: each month's donation carries the pledge's choice. */
  get public(): boolean {
    return this.#public;
  }

  get name(): string | null {
    return this.#name;
  }

  toSnapshot(): MonthlyDonationSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      accountId: this.#accountId,
      amount: this.#amount,
      public: this.#public,
      name: this.#name,
      status: this.#status,
      charges: [...this.#charges],
      createdAt: this.#createdAt,
      endedAt: this.#endedAt,
    };
  }
}

/** An amount is a whole number of cents, at least 100, as a donation's. */
function validAmount(amount: number): IResult<number> {
  if (!Number.isInteger(amount) || amount < 100) return Result.fail(new InvalidDonationAmount(amount));
  return Result.ok(amount);
}
