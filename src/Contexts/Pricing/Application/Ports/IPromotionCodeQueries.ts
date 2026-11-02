import { PromotionCodeView } from '@Contexts/Pricing/Application/ReadModel/PromotionCodeView';

/** What Pricing reads of a listing's promotion codes, from committed rows, in the order they were created. */
export interface IPromotionCodeQueries {
  forListing(listingId: string): Promise<PromotionCodeView[]>;
}
