import { IResult } from '@Architecture/Domain';

import { PromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';

/** The promotion codes as the write side needs them: loaded by listing and text, saved at the version they were read at. */
export interface IPromotionCodes {
  /** The code of the listing with this text (any case), or null when the listing has none with it. */
  findByCode({ listingId, code }: { listingId: string; code: string }): Promise<PromotionCode | null>;

  /** Stores a new code, or the uses it took, at version + 1. Fails when the code is taken on its listing, or changed since it was read. */
  save(code: PromotionCode): Promise<IResult<unknown>>;
}
