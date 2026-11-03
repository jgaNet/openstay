import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidPromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';

/** What a promotion code gives and how often: a percentage off the nights (1 to 50) and a number of uses (1 or more). */
export interface PromotionCodeOfferFields {
  percent: number;
  uses: number;
}

export class PromotionCodeOffer extends ValueObject<PromotionCodeOfferFields> {
  static readonly MAX_PERCENT = 50;

  static create(raw: PromotionCodeOfferFields): IResult<PromotionCodeOffer> {
    const { percent, uses } = raw;
    const valid =
      Number.isSafeInteger(percent) &&
      percent >= 1 &&
      percent <= PromotionCodeOffer.MAX_PERCENT &&
      Number.isSafeInteger(uses) &&
      uses >= 1;
    if (!valid) return Result.fail(new InvalidPromotionCode());
    return Result.ok(new PromotionCodeOffer({ percent, uses }));
  }

  /** Rebuilds the offer from storage: throws on corrupted data. */
  static fromSnapshot(fields: PromotionCodeOfferFields): PromotionCodeOffer {
    const offer = PromotionCodeOffer.create(fields);
    if (offer.isFailure()) throw new Error('The stored promotion code offer is corrupted');
    return offer.data;
  }

  private constructor(fields: PromotionCodeOfferFields) {
    super(fields);
  }

  get details(): PromotionCodeOfferFields {
    return this.value;
  }

  protected equalsValue(a: PromotionCodeOfferFields, b: PromotionCodeOfferFields): boolean {
    return a.percent === b.percent && a.uses === b.uses;
  }
}
