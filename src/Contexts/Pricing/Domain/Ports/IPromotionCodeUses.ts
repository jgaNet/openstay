import { IResult } from '@Architecture/Domain';

/**
 * The write port of Pricing that Booking asks to take one use of a promotion code, when a booking is made from a quote with it. It runs
 * in the booking's own transaction, behind the code's version check: a use that loses a race is a ConcurrencyConflictException, and the
 * last use cannot be taken twice (feature 43, ADR 47). The Domain names no execution context: the caller's `Context` (the request's
 * transaction and bus) is given by the composition root, and PromotionCodeUsage, in Application, is its one answer.
 */
export interface IPromotionCodeUses<Context> {
  use({ listingId, code }: { listingId: string; code: string }, context: Context): Promise<IResult<unknown>>;
}
