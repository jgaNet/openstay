import { PromotionCodeView } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeReadModels';

/** The promotion codes of a listing as read models, in the order they were created. Never an aggregate. */
export interface IPromotionCodeQueries {
  findByListing(listingId: string): Promise<PromotionCodeView[]>;
}
