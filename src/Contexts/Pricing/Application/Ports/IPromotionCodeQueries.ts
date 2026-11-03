import { PromotionCodeReadModel } from '@Contexts/Pricing/Application/ReadModel/PromotionCodeReadModel';

/** The promotion codes as the read side shows them: what a host's screen needs, never an aggregate. Who may read them is the query's rule. */
export interface IPromotionCodeQueries {
  /** The codes of a listing, in the order they were created. */
  listOfListing(listingId: string): Promise<PromotionCodeReadModel[]>;
}
