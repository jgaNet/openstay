/** A promotion code as a stay asks it: its text in capitals, the percentage it gives and the uses left. */
export interface PromotionCodeTermsFields {
  code: string;
  percent: number;
  usesLeft: number;
}

/**
 * The read port of Pricing that Booking asks for a promotion code of a listing, when a quote is given. Answered from what is stored,
 * read when it is asked and never cached. A text that is not a code, or a code the listing does not have, is null.
 */
export interface IPromotionCodeTerms {
  termsOf({ listingId, code }: { listingId: string; code: string }): Promise<PromotionCodeTermsFields | null>;
}
