import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { RunningCostsSetEvent } from './RunningCostsEvents';
import { InvalidRunningCosts } from './TransparencyExceptions';

/** What an administrator decides about one month's running costs. */
export interface RunningCostsDecision {
  amount: number;
  adminId: string;
  at: string;
}

export interface RunningCostsSnapshot {
  id: string;
  version: number;
  month: string;
  amount: number;
}

/**
 * What running Port Ouvert cost in one month, everything but the provider's fees (feature 82, ADR 83). There is one per month; entering it
 * again replaces it, and a month with none reads 0. An amount is a whole number of cents, 0 or more, and anything else is refused as a
 * failed Result. Entering it records RunningCostsSet.
 */
export class RunningCosts extends AggregateRoot {
  readonly #month: string;
  #amount: number;

  private constructor(id: Id, version: number, month: string, amount: number) {
    super(id, version);
    this.#month = month;
    this.#amount = amount;
  }

  /** Enters the running costs of a month that has none yet, and records that they were set. */
  static create(input: { month: string } & RunningCostsDecision): IResult<RunningCosts> {
    const amount = RunningCosts.#check(input.amount);
    if (amount.isFailure()) return Result.fail(amount.error);

    const costs = new RunningCosts(Id.generate(), 0, input.month, input.amount);
    costs.record(
      RunningCostsSetEvent.set({
        month: input.month,
        amount: input.amount,
        adminId: input.adminId,
        at: input.at,
      }),
    );
    return Result.ok(costs);
  }

  /** Rebuilds the running costs of a month from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: RunningCostsSnapshot): RunningCosts {
    return new RunningCosts(new Id(snapshot.id), snapshot.version, snapshot.month, snapshot.amount);
  }

  /** Replaces the running costs of the month with the ones an administrator entered, and records that they were set. */
  replace(decision: RunningCostsDecision): IResult<RunningCosts> {
    const amount = RunningCosts.#check(decision.amount);
    if (amount.isFailure()) return Result.fail(amount.error);

    this.#amount = decision.amount;
    this.record(
      RunningCostsSetEvent.set({
        month: this.#month,
        amount: decision.amount,
        adminId: decision.adminId,
        at: decision.at,
      }),
    );
    return Result.ok(this);
  }

  get month(): string {
    return this.#month;
  }

  get amount(): number {
    return this.#amount;
  }

  toSnapshot(): RunningCostsSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      month: this.#month,
      amount: this.#amount,
    };
  }

  static #check(amount: number): IResult<null> {
    if (!Number.isInteger(amount) || amount < 0) return Result.fail(new InvalidRunningCosts(amount));
    return Result.ok(null);
  }
}
