import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  PromotionCodeCreatedEvent,
  PromotionCodeUsedEvent,
} from '@Contexts/Pricing/Domain/PromotionCode/Events/PromotionCodeEvents';
import {
  PromotionCodeInvalid,
  PromotionCodeNotUsable,
} from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';

/** The fewest letters and digits a code has, and the most (docs/adr/0045-promotion-codes.md). */
export const MIN_CODE_LENGTH = 4;
export const MAX_CODE_LENGTH = 20;
/** The smallest and the largest percentage a code takes off the nights, in whole percent. */
export const MIN_PROMOTION_PERCENT = 1;
export const MAX_PROMOTION_PERCENT = 50;

/** A code as a host sets it: its spelling in capitals, its percentage and its number of uses. */
export interface PromotionCodeFields {
  code: string;
  percent: number;
  uses: number;
}

/** What a usable code offers a stay: its spelling in capitals and the whole percentage it takes off the nights. */
export interface PromotionCodeOffer {
  code: string;
  percent: number;
}

/** A code as it is stored: plain values, and the uses already taken of it. */
export interface PromotionCodeSnapshot extends PromotionCodeFields {
  id: string;
  listingId: string;
  version: number;
  usesTaken: number;
}

/** The spelling a code is kept in: its letters and digits in capitals, so that a code is case-insensitive. */
export function normalizedCode(code: string): string {
  return code.toUpperCase();
}

/**
 * Checks a code's fields: a code of 4 to 20 letters and digits, a whole percentage from 1 to 50, and a whole number of uses,
 * 1 or more. Each is checked as the value the host sent, whatever its type.
 */
export function promotionCodeFieldsOf({
  code,
  percent,
  uses,
}: {
  code: unknown;
  percent: unknown;
  uses: unknown;
}): IResult<PromotionCodeFields> {
  const codeValid = typeof code === 'string' && /^[A-Za-z0-9]{4,20}$/.test(code);
  const percentValid =
    Number.isInteger(percent) &&
    (percent as number) >= MIN_PROMOTION_PERCENT &&
    (percent as number) <= MAX_PROMOTION_PERCENT;
  const usesValid = Number.isInteger(uses) && (uses as number) >= 1;
  if (!codeValid || !percentValid || !usesValid) {
    return Result.fail(new PromotionCodeInvalid({ code, percent, uses }));
  }
  return Result.ok({ code: normalizedCode(code as string), percent: percent as number, uses: uses as number });
}

/**
 * A promotion code of one listing: a code a host gives to friends and returning guests, with a percentage off the nights and
 * a number of uses. A quote may give it; a booking made from that quote takes one use, and the last use cannot be taken twice,
 * since a use is taken only when one is left (docs/adr/0045-promotion-codes.md). A cancelled booking does not give its use back.
 */
export class PromotionCode extends AggregateRoot {
  readonly #listingId: string;
  readonly #code: string;
  readonly #percent: number;
  readonly #uses: number;
  #usesTaken: number;

  private constructor(fields: {
    id: Id;
    version: number;
    listingId: string;
    code: string;
    percent: number;
    uses: number;
    usesTaken: number;
  }) {
    super(fields.id, fields.version);
    this.#listingId = fields.listingId;
    this.#code = fields.code;
    this.#percent = fields.percent;
    this.#uses = fields.uses;
    this.#usesTaken = fields.usesTaken;
  }

  /** Creates a code, if its fields are valid. Its Id is generated here, and its creation is recorded. Uniqueness is the command's. */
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
    const fields = promotionCodeFieldsOf({ code, percent, uses });
    if (fields.isFailure()) return fields;

    const promotion = new PromotionCode({
      id: Id.generate(),
      version: 0,
      listingId,
      code: fields.data.code,
      percent: fields.data.percent,
      uses: fields.data.uses,
      usesTaken: 0,
    });
    promotion.record(
      PromotionCodeCreatedEvent.set({
        codeId: promotion.id.value,
        listingId,
        code: fields.data.code,
        percent: fields.data.percent,
        uses: fields.data.uses,
      }),
    );
    return Result.ok(promotion);
  }

  /** Rebuilds a code from storage. Records nothing. */
  static fromSnapshot(snapshot: PromotionCodeSnapshot): PromotionCode {
    return new PromotionCode({
      id: new Id(snapshot.id),
      version: snapshot.version,
      listingId: snapshot.listingId,
      code: snapshot.code,
      percent: snapshot.percent,
      uses: snapshot.uses,
      usesTaken: snapshot.usesTaken,
    });
  }

  toSnapshot(): PromotionCodeSnapshot {
    return {
      id: this._id.value,
      listingId: this.#listingId,
      version: this.version,
      code: this.#code,
      percent: this.#percent,
      uses: this.#uses,
      usesTaken: this.#usesTaken,
    };
  }

  /** The offer this code makes a stay, if it has a use left; a code with none left is not usable. */
  offer(): IResult<PromotionCodeOffer> {
    if (this.usesLeft <= 0)
      return Result.fail(new PromotionCodeNotUsable({ listingId: this.#listingId, code: this.#code }));
    return Result.ok({ code: this.#code, percent: this.#percent });
  }

  /** Takes one use of the code, if one is left, and records PromotionCodeUsed. The last use can be taken once only. */
  use(): IResult<unknown> {
    const offer = this.offer();
    if (offer.isFailure()) return offer;

    this.#usesTaken += 1;
    this.record(
      PromotionCodeUsedEvent.set({
        codeId: this._id.value,
        listingId: this.#listingId,
        code: this.#code,
        usesLeft: this.usesLeft,
      }),
    );
    return Result.ok();
  }

  get id(): Id {
    return this._id;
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

  /** The uses of the code not taken yet: its uses, less those taken. */
  get usesLeft(): number {
    return this.#uses - this.#usesTaken;
  }
}
