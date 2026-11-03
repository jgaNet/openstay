import { IResult } from '@Architecture/Domain';

import { PromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';

/** The promotion codes, read and saved as aggregates. Saving a code that was read is checked against its version (ADR 25). */
export interface IPromotionCodes {
  /** The code of the listing with this name (capitals), or `null` when the listing has none by that name. */
  findByListingAndCode(listingId: string, code: string): Promise<PromotionCode | null>;
  /** Stores a new code, or the uses taken of one read at its version; a name the listing already has, or a stale version, is a refusal. */
  save(code: PromotionCode): Promise<IResult<undefined>>;
}
