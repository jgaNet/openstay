import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { PromotionCodeCreatedEvent, PromotionCodeUsedEvent } from './PromotionCodeEvents';
import {
  InvalidPromotionCode,
  InvalidPromotionCodePercent,
  InvalidPromotionCodeUses,
  PromotionCodeNotAvailable,
} from './PromotionCodeExceptions';

export const PROMOTION_CODE_PERCENT_MIN = 1;
export const PROMOTION_CODE_PERCENT_MAX = 50;

/**
 * The shortest name a new code may have. A code is a secret a traveller types: a short one is guessed by trying names until a
 * quote takes one, so a new code is 8 letters and digits at least (36^8 names). Codes created before this rule had 4 to 7 and
 * stay as they are: they are still read and still taken; the rule is applied when a code is created, never when one is read.
 */
export const PROMOTION_CODE_MIN_LENGTH = 8;

/**
 * The name of a code as the listing keeps it: 4 to 20 letters and digits, in capitals. `null` when the text is not one. This is
 * the shape of every stored code, old ones included; a new code is longer (`PROMOTION_CODE_MIN_LENGTH`).
 */
export function normaliseCode(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9]{4,20}$/.test(raw)) return null;
  return raw.toUpperCase();
}

/** The uses a code has left: its uses less the ones taken, never below 0. */
export function usesLeftOf({ uses, used }: { uses: number; used: number }): number {
  return Math.max(0, uses - used);
}

export interface PromotionCodeSnapshot {
  id: string;
  listingId: string;
  code: string;
  percent: number;
  uses: number;
  used: number;
  /** As stored: validated by `fromSnapshot`, never trusted. */
  version: number;
}

/**
 * A code a host gives to friends and returning guests on one listing (ADR 47). It is a percentage off the nights of a stay, from
 * 1 to 50, and it can be used a number of times, 1 or more. Its name is unique on the listing and case-insensitive. A quote takes
 * its discount when it is the largest one the stay could take; a booking made from that quote takes one use, and the last use
 * cannot be taken twice: the code's version refuses the second writer, which is re-read and refused (ADR 25).
 */
export class PromotionCode extends AggregateRoot {
  readonly #listingId: string;
  readonly #code: string;
  readonly #percent: number;
  readonly #uses: number;
  #used: number;

  private constructor(
    id: Id,
    listingId: string,
    code: string,
    percent: number,
    uses: number,
    used: number,
    version: number,
  ) {
    super(id, version);
    this.#listingId = listingId;
    this.#code = code;
    this.#percent = percent;
    this.#uses = uses;
    this.#used = used;
  }

  /**
   * Creates a code on a listing, and records that it was created. The name (8 to 20 letters and digits), the percentage and the
   * uses are validated here.
   */
  static create({
    listingId,
    code,
    percent,
    uses,
  }: {
    listingId: string;
    code: unknown;
    percent: unknown;
    uses: unknown;
  }): IResult<PromotionCode> {
    const name = normaliseCode(code);
    if (name === null || name.length < PROMOTION_CODE_MIN_LENGTH) return Result.fail(new InvalidPromotionCode(code));
    if (!isWhole(percent, PROMOTION_CODE_PERCENT_MIN, PROMOTION_CODE_PERCENT_MAX)) {
      return Result.fail(new InvalidPromotionCodePercent(percent));
    }
    if (!Number.isInteger(uses) || (uses as number) < 1) return Result.fail(new InvalidPromotionCodeUses(uses));

    const created = new PromotionCode(Id.generate(), listingId, name, percent as number, uses as number, 0, 0);
    created.record(PromotionCodeCreatedEvent.set({ promotionCodeId: created._id.value, listingId, code: name }));
    return Result.ok(created);
  }

  /** Rebuilds a code from storage. It records nothing: a stored code is not a new fact. */
  static fromSnapshot(snapshot: PromotionCodeSnapshot): PromotionCode {
    const name = normaliseCode(snapshot.code);
    if (name === null || !isWhole(snapshot.percent, PROMOTION_CODE_PERCENT_MIN, PROMOTION_CODE_PERCENT_MAX)) {
      throw new Error(`Promotion code ${snapshot.id} holds an invalid code or percentage`);
    }
    if (!Number.isInteger(snapshot.uses) || snapshot.uses < 1 || snapshot.used < 0 || snapshot.used > snapshot.uses) {
      throw new Error(`Promotion code ${snapshot.id} holds an invalid number of uses`);
    }
    return new PromotionCode(
      new Id(snapshot.id),
      snapshot.listingId,
      name,
      snapshot.percent,
      snapshot.uses,
      snapshot.used,
      snapshot.version,
    );
  }

  /** Takes one use, for a booking made from a quote with the code. A code with no use left refuses it, and so does nothing else. */
  use(): IResult<undefined> {
    if (this.usesLeft === 0) return Result.fail(new PromotionCodeNotAvailable(this.#code));
    this.#used += 1;
    this.record(
      PromotionCodeUsedEvent.set({
        promotionCodeId: this._id.value,
        listingId: this.#listingId,
        code: this.#code,
      }),
    );
    return Result.ok();
  }

  /**
   * Gives back a use taken for a booking that was then refused, so a refused booking uses nothing. Nothing is recorded: no fact
   * happened, as no booking was made.
   */
  giveBackUse(): void {
    if (this.#used > 0) this.#used -= 1;
  }

  get listingId(): string {
    return this.#listingId;
  }

  get code(): string {
    return this.#code;
  }

  get percent(): number {
    return this.#percent;
  }

  get uses(): number {
    return this.#uses;
  }

  get usesLeft(): number {
    return usesLeftOf({ uses: this.#uses, used: this.#used });
  }

  toSnapshot(): PromotionCodeSnapshot {
    return {
      id: this._id.value,
      listingId: this.#listingId,
      code: this.#code,
      percent: this.#percent,
      uses: this.#uses,
      used: this.#used,
      version: this.version,
    };
  }
}

function isWhole(value: unknown, min: number, max: number): boolean {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}
