import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { PromotionCodeNoUseLeft } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';
import {
  PromotionCodeOffer,
  PromotionCodeOfferFields,
} from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeOffer';
import { PromotionCodeText } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeText';
import {
  PromotionCodeCreatedEvent,
  PromotionCodeUsedEvent,
} from '@Contexts/Pricing/Domain/PromotionCode/Events/PromotionCodeEvents';

/** What the database holds of one promotion code, as last written. */
export interface PromotionCodeSnapshot {
  id: string;
  listingId: string;
  code: string;
  percent: number;
  uses: number;
  used: number;
  version: number;
}

/**
 * A code a host gives on one listing: a percentage off the nights of the stays that use it, and a number of uses that never goes
 * below zero. Using it takes one use; a cancelled booking does not give it back. Which listing it is for, and who may create it, are
 * the caller's to establish; the aggregate keeps the code and its uses, and records the facts.
 */
export class PromotionCode extends AggregateRoot {
  readonly listingId: string;
  readonly #text: PromotionCodeText;
  readonly #offer: PromotionCodeOffer;
  #used: number;

  private constructor(
    id: Id,
    listingId: string,
    text: PromotionCodeText,
    offer: PromotionCodeOffer,
    used: number,
    version: number,
  ) {
    super(id, version);
    this.listingId = listingId;
    this.#text = text;
    this.#offer = offer;
    this.#used = used;
  }

  /** A new code with no use taken; records PromotionCodeCreated. Refused when the code, the percentage or the uses are not valid. */
  static create({
    listingId,
    code,
    percent,
    uses,
  }: { listingId: string; code: string } & PromotionCodeOfferFields): IResult<PromotionCode> {
    const text = PromotionCodeText.create(code);
    if (text.isFailure()) return Result.fail(text.error);
    const offer = PromotionCodeOffer.create({ percent, uses });
    if (offer.isFailure()) return Result.fail(offer.error);

    const created = new PromotionCode(Id.generate(), listingId, text.data, offer.data, 0, 0);
    created.record(
      PromotionCodeCreatedEvent.set({
        codeId: created._id.value,
        listingId,
        code: text.data.details,
        percent,
        uses,
      }),
    );
    return Result.ok(created);
  }

  /** Rebuilds a code from storage: records nothing, and throws on corrupted data. */
  static fromSnapshot(snapshot: PromotionCodeSnapshot): PromotionCode {
    return new PromotionCode(
      new Id(snapshot.id),
      snapshot.listingId,
      PromotionCodeText.fromSnapshot(snapshot.code),
      PromotionCodeOffer.fromSnapshot({ percent: snapshot.percent, uses: snapshot.uses }),
      snapshot.used,
      snapshot.version,
    );
  }

  get code(): string {
    return this.#text.details;
  }

  get percent(): number {
    return this.#offer.details.percent;
  }

  get uses(): number {
    return this.#offer.details.uses;
  }

  get used(): number {
    return this.#used;
  }

  get usesLeft(): number {
    return this.#offer.details.uses - this.#used;
  }

  /** Takes one use of the code. Refused with no use left, and nothing changes; otherwise records PromotionCodeUsed. */
  useOnce(): IResult<unknown> {
    if (this.usesLeft < 1) return Result.fail(new PromotionCodeNoUseLeft());
    this.#used += 1;
    this.record(
      PromotionCodeUsedEvent.set({
        codeId: this._id.value,
        listingId: this.listingId,
        code: this.code,
        usesLeft: this.usesLeft,
      }),
    );
    return Result.ok();
  }

  toSnapshot(): PromotionCodeSnapshot {
    return {
      id: this._id.value,
      listingId: this.listingId,
      code: this.code,
      percent: this.percent,
      uses: this.uses,
      used: this.#used,
      version: this.version,
    };
  }
}
