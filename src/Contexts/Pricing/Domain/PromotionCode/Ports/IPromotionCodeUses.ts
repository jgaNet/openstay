import { IResult } from '@Architecture/Domain';

/**
 * Takes and gives back a use of a promotion code, for Booking, which asks for it through its own port (ADR 47). Each call runs in
 * a transaction of its own, begun before the booking's: the booking's transaction holds the write turn and cannot be joined. A
 * refusal (the code is not the listing's, or has no use left) is a failed Result.
 */
export interface IPromotionCodeUses {
  take(listingId: string, code: string): Promise<IResult<undefined>>;
  giveBack(listingId: string, code: string): Promise<IResult<undefined>>;
}
